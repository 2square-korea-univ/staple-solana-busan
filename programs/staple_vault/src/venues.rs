//! 랜딩처와 포지션: 등록, 교환비 동기화, 배분(`allocate`)과 회수(`deallocate`).
//!
//! 자금 경로는 늘 `보관 계정(금고 PDA) ↔ 중간 계정(랜딩처 권한 PDA) ↔ 랜딩처`다.
//! 금고 PDA 서명은 토큰 프로그램에만 넘기고, 랜딩처 CPI에는 그 처 전용 권한 PDA만 서명한다.

use anchor_lang::prelude::*;
use anchor_spl::token::Token;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::adapters::{self, Snapshot, VenueAccounts};
use crate::constants::*;
use crate::error::VaultError;
use crate::events::*;
use crate::math::{self, Rounding};
use crate::state::{Position, Vault, Venue, VenueKind};

/// 문자열을 16바이트 이름으로. 남는 자리는 0, 16바이트를 넘으면 거절한다.
pub fn name_bytes(name: &str) -> Result<[u8; NAME_LEN as usize]> {
    let bytes = name.as_bytes();
    require!(bytes.len() <= NAME_LEN as usize, VaultError::InvalidName);
    let mut out = [0u8; NAME_LEN as usize];
    out[..bytes.len()].copy_from_slice(bytes);
    Ok(out)
}

/// 포지션 하나의 교환비를 랜딩처 장부에서 읽어 갱신한다. 상승은 `max_rate_apr_bps`로 묶고,
/// 하락은 반영하지 않는다. 랜딩처 교환비의 최고값은 `peak_rate`에 남긴다.
/// `state`가 그 포지션의 상태 계정이 아니거나 자산이 다르면 거절한다.
///
/// 누구나 부르므로, 하락을 받으면 랜딩처 교환비를 잠깐 낮춘 채(플래시 대출, 트랜잭션 묶음)
/// 동기화해 저장값을 내릴 수 있다. 저장값은 상승 속도 상한으로만 회복되므로 그동안 상환자는
/// 덜 받고, 낮아진 기준에서 다시 낮춘 교환비로 싸게 예치할 수 있다. 그래서 하락은 관리자가
/// `recognize_venue_loss`로만 반영한다.
///
/// 장부 영수증이 0인 포지션은 교환비가 가치에 들어가지 않으므로 저장값과 최고값을 상승 속도
/// 상한 없이 지금 값으로 맞춘다. 손실 뒤 영수증 공급이 0이 되어 교환비가 1.0으로 돌아간
/// 랜딩처가 예치를 막거나, 묵은 높은 교환비로 다음 배분을 부풀려 장부에 올리거나, 잠깐 낮춘
/// 교환비가 상한 속도로만 회복돼 다음 배분이 장부 가치 검사에 걸리지 않게 하려는 것이다.
/// 배분하면 랜딩처가 같은 교환비로 영수증을 찍으므로 장부 가치는 보낸 수량과 맞는다.
pub fn sync_position(
    vault: &mut Vault,
    vault_key: Pubkey,
    index: usize,
    state: &AccountInfo,
    now: i64,
) -> Result<Snapshot> {
    let kind = vault.venues[vault.positions[index].venue_index as usize].kind;
    let asset_mint = vault.assets[vault.positions[index].asset_index as usize].mint;
    let max_apr = vault.max_rate_apr_bps;
    let position = &mut vault.positions[index];
    require_keys_eq!(
        state.key(),
        position.venue_state,
        VaultError::VenueAccountMismatch
    );
    let snapshot = adapters::snapshot(kind, state)?;
    require_keys_eq!(
        snapshot.liquidity_mint,
        asset_mint,
        VaultError::VenueAssetMismatch
    );

    let venue_rate = math::rate_from(snapshot.total_underlying, snapshot.total_units)
        .ok_or(VaultError::MathOverflow)?;
    let guarded = math::guard_rate(
        position.rate,
        venue_rate,
        now.saturating_sub(position.rate_updated_at),
        max_apr,
    );
    let rate = if position.units == 0 {
        position.peak_rate = venue_rate;
        venue_rate
    } else {
        position.peak_rate = position.peak_rate.max(venue_rate);
        guarded.max(position.rate)
    };
    position.rate = rate;
    position.rate_updated_at = now;
    position.available = snapshot.available;
    emit!(PositionSynced {
        vault: vault_key,
        position_index: index as u8,
        venue_rate,
        rate,
        available: snapshot.available,
    });
    Ok(snapshot)
}

/// 포지션 순서대로 하나씩 받은 상태 계정으로 모든 포지션을 동기화한다.
/// 손상 표시된 포지션은 주소만 대조하고 읽지 않는다(망가진 랜딩처가 상환을 막지 못하게).
///
/// 돌려주는 값: 포지션마다 랜딩처 장부의 지금 교환비(상승 속도 상한을 걸기 전). 손상 표시된
/// 포지션 자리에는 저장된 교환비를 넣는다(평가에서 0으로 본다). `require_rate_not_fallen`을
/// 통과한 값은 `peak_rate` 이상이라 저장값 이상이다.
pub fn sync_all(
    vault: &mut Vault,
    vault_key: Pubkey,
    states: &[AccountInfo],
    now: i64,
) -> Result<Vec<u64>> {
    require!(
        states.len() == vault.positions.len(),
        VaultError::InvalidVenueStates
    );
    let mut venue_rates = Vec::with_capacity(states.len());
    for (index, state) in states.iter().enumerate() {
        if vault.positions[index].impaired {
            require_keys_eq!(
                state.key(),
                vault.positions[index].venue_state,
                VaultError::VenueAccountMismatch
            );
            venue_rates.push(vault.positions[index].rate);
            continue;
        }
        let snapshot = sync_position(vault, vault_key, index, state, now)?;
        let venue_rate = math::rate_from(snapshot.total_underlying, snapshot.total_units)
            .ok_or(VaultError::MathOverflow)?;
        venue_rates.push(venue_rate);
    }
    Ok(venue_rates)
}

/// 랜딩처 교환비가 지금까지 본 최고값(`peak_rate`)보다 낮으면 거절한다(`VenueRateFell`).
///
/// 랜딩처 교환비를 잠깐 낮췄다 되돌리면(플래시 대출, 트랜잭션 묶음) 예치 가격이 싸지고 랜딩처
/// 출금·in-kind에서 영수증을 더 내주게 된다. 그래서 랜딩처 교환비로 값을 정하는 경로(예치,
/// 상환 leg, `allocate`, `deallocate`)는 최고값보다 낮은 교환비를 받지 않는다. 동기화는 최고값을 내리지
/// 않으므로 앞선 트랜잭션이나 슬롯에서 낮춰 두어도 통하지 않는다. 실제 손실이면 관리자가
/// `recognize_venue_loss`로 반영할 때까지 이 경로들이 멈춘다. 버퍼만 쓰는 상환은 저장값만
/// 쓰므로 이 검사를 하지 않는다(상환이 막히지 않게).
pub fn require_rate_not_fallen(position: &Position, venue_rate: u64) -> Result<()> {
    require!(venue_rate >= position.peak_rate, VaultError::VenueRateFell);
    Ok(())
}

/// 랜딩처 `venue_index`에 있는 가치(단위 자산 × 10^6). 손상 표시된 포지션은 0이다.
pub fn venue_value(vault: &Vault, venue_index: u8, rounding: Rounding) -> Result<u64> {
    let mut total: u64 = 0;
    for position in vault.positions.iter() {
        if position.venue_index != venue_index || position.impaired {
            continue;
        }
        let slot = &vault.assets[position.asset_index as usize];
        let amount = math::units_value(position.units, position.rate, rounding)
            .ok_or(VaultError::MathOverflow)?;
        let value = math::asset_value(amount, slot.price, slot.decimals, rounding)
            .ok_or(VaultError::MathOverflow)?;
        total = total.checked_add(value).ok_or(VaultError::MathOverflow)?;
    }
    Ok(total)
}

/// 넘겨받은 랜딩처 계정이 등록된 포지션과 맞는지 확인한다.
/// 유동성 계정과 영수증 mint는 랜딩처 프로그램이 자기 상태 계정과 대조한다.
pub fn check_venue_accounts(
    vault: &Vault,
    vault_key: &Pubkey,
    index: usize,
    accounts: &VenueAccounts,
) -> Result<()> {
    let position = &vault.positions[index];
    let venue = &vault.venues[position.venue_index as usize];
    let slot = &vault.assets[position.asset_index as usize];
    require_keys_eq!(
        accounts.program.key(),
        venue.program,
        VaultError::VenueAccountMismatch
    );
    require_keys_eq!(
        accounts.state.key(),
        position.venue_state,
        VaultError::VenueAccountMismatch
    );
    require_keys_eq!(
        accounts.receipt.key(),
        position.receipt,
        VaultError::VenueAccountMismatch
    );
    require_keys_eq!(
        accounts.staging.key(),
        position.staging,
        VaultError::VenueAccountMismatch
    );
    require_keys_eq!(
        accounts.asset_mint.key(),
        slot.mint,
        VaultError::SlotAccountMismatch
    );
    require_keys_eq!(
        accounts.asset_token_program.key(),
        *accounts.asset_mint.owner,
        VaultError::VenueAccountMismatch
    );
    require_keys_eq!(
        accounts.token_program.key(),
        anchor_spl::token::ID,
        VaultError::VenueAccountMismatch
    );
    let authority = Pubkey::create_program_address(
        &[
            VENUE_AUTH_SEED,
            vault_key.as_ref(),
            &[position.venue_index],
            &[venue.authority_bump],
        ],
        &crate::ID,
    )
    .map_err(|_| error!(VaultError::VenueAccountMismatch))?;
    require_keys_eq!(
        accounts.authority.key(),
        authority,
        VaultError::VenueAccountMismatch
    );
    Ok(())
}

/// 랜딩처 권한 PDA 서명 seed 재료. `[venue_index]`와 `[bump]`.
pub fn venue_seed_parts(vault: &Vault, index: usize) -> ([u8; 1], [u8; 1]) {
    let venue_index = vault.positions[index].venue_index;
    let bump = vault.venues[venue_index as usize].authority_bump;
    ([venue_index], [bump])
}

/// 중간 계정에서 보관 계정으로 `amount`를 옮긴다(랜딩처 권한 PDA 서명). 보관 계정에 실제로
/// 들어온 양을 돌려준다.
pub fn staging_to_reserve<'info>(
    accounts: &VenueAccounts<'_, 'info>,
    reserve: &AccountInfo<'info>,
    amount: u64,
    signer: &[&[&[u8]]],
) -> Result<u64> {
    let before = adapters::read_token_account(reserve)?.amount;
    let decimals = {
        let data = accounts.asset_mint.try_borrow_data()?;
        Mint::try_deserialize(&mut &data[..])?.decimals
    };
    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            accounts.asset_token_program.key(),
            TransferChecked {
                from: accounts.staging.clone(),
                mint: accounts.asset_mint.clone(),
                to: reserve.clone(),
                authority: accounts.authority.clone(),
            },
            signer,
        ),
        amount,
        decimals,
    )?;
    let after = adapters::read_token_account(reserve)?.amount;
    after
        .checked_sub(before)
        .ok_or_else(|| error!(VaultError::MathOverflow))
}

/// 영수증 `units`를 랜딩처에 돌려주고 받은 자산을 보관 계정으로 옮긴다.
/// 돌려주는 값은 보관 계정에 들어온 수량이다. 영수증이 정확히 `units`만큼 줄지 않았거나
/// 중간 계정에 자산이 남으면 거절한다.
pub fn withdraw_to_reserve<'info>(
    kind: VenueKind,
    accounts: &VenueAccounts<'_, 'info>,
    reserve: &AccountInfo<'info>,
    units: u64,
    signer: &[&[&[u8]]],
) -> Result<u64> {
    let staging_before = adapters::read_token_account(accounts.staging)?.amount;
    let units_before = adapters::receipt_units(kind, accounts)?;
    adapters::withdraw(kind, accounts, units, signer)?;
    let units_after = adapters::receipt_units(kind, accounts)?;
    require!(
        units_before.checked_sub(units_after) == Some(units),
        VaultError::VenueTamperedAccount
    );
    let received = adapters::read_token_account(accounts.staging)?
        .amount
        .checked_sub(staging_before)
        .ok_or(VaultError::VenueTamperedAccount)?;
    let credited = if received > 0 {
        staging_to_reserve(accounts, reserve, received, signer)?
    } else {
        0
    };
    require!(
        adapters::read_token_account(accounts.staging)?.amount == staging_before,
        VaultError::VenueTamperedAccount
    );
    adapters::check_untouched(kind, accounts)?;
    Ok(credited)
}

/// 장부에서 포지션 몫 `units`를 뺄 때 줄어드는 평가액(자산 최소 단위, 내림 기준).
pub fn booked_drop(position: &Position, units: u64) -> Result<u64> {
    let before = math::units_value(position.units, position.rate, Rounding::Down)
        .ok_or(VaultError::MathOverflow)?;
    let after = math::units_value(position.units - units, position.rate, Rounding::Down)
        .ok_or(VaultError::MathOverflow)?;
    Ok(before - after)
}

// ------------------------------------------------------------- handlers

pub fn register_venue(
    ctx: Context<crate::AdminOnly>,
    kind: VenueKind,
    max_weight_bps: u16,
    label: String,
) -> Result<()> {
    require!(
        max_weight_bps > 0 && max_weight_bps <= BPS_DENOMINATOR,
        VaultError::InvalidWeightCap
    );
    let label = name_bytes(&label)?;
    let vault_key = ctx.accounts.vault.key();
    let vault = &mut ctx.accounts.vault;
    require!(
        vault.venues.len() < MAX_VENUES as usize,
        VaultError::TooManyVenues
    );
    let venue_index = vault.venues.len() as u8;
    let (authority, authority_bump) = Pubkey::find_program_address(
        &[VENUE_AUTH_SEED, vault_key.as_ref(), &[venue_index]],
        &crate::ID,
    );
    let program = adapters::program_id(kind);
    vault.venues.push(Venue {
        kind,
        program,
        max_weight_bps,
        deposits_enabled: true,
        label,
        authority_bump,
    });
    emit!(VenueRegistered {
        vault: vault_key,
        venue_index,
        program,
        authority,
        max_weight_bps,
    });
    Ok(())
}

pub fn set_venue_config(
    ctx: Context<crate::AdminOnly>,
    venue_index: u8,
    max_weight_bps: u16,
    deposits_enabled: bool,
) -> Result<()> {
    require!(
        max_weight_bps > 0 && max_weight_bps <= BPS_DENOMINATOR,
        VaultError::InvalidWeightCap
    );
    let vault_key = ctx.accounts.vault.key();
    let venue = ctx
        .accounts
        .vault
        .venues
        .get_mut(venue_index as usize)
        .ok_or(VaultError::VenueNotRegistered)?;
    venue.max_weight_bps = max_weight_bps;
    venue.deposits_enabled = deposits_enabled;
    emit!(VenueConfigUpdated {
        vault: vault_key,
        venue_index,
        max_weight_bps,
        deposits_enabled,
    });
    Ok(())
}

pub fn set_position_impaired(
    ctx: Context<crate::AdminOnly>,
    position_index: u8,
    impaired: bool,
) -> Result<()> {
    let vault_key = ctx.accounts.vault.key();
    let position = ctx
        .accounts
        .vault
        .positions
        .get_mut(position_index as usize)
        .ok_or(VaultError::PositionNotRegistered)?;
    position.impaired = impaired;
    emit!(PositionImpairedSet {
        vault: vault_key,
        position_index,
        impaired,
    });
    Ok(())
}

/// 포지션 등록의 공통 부분. 반환값은 새 포지션 위치.
fn push_position(
    vault: &mut Vault,
    vault_key: Pubkey,
    venue_index: u8,
    kind: VenueKind,
    asset_mint: Pubkey,
    state: &AccountInfo,
    receipt: Pubkey,
    staging: Pubkey,
    receipt_mint: Option<Pubkey>,
) -> Result<()> {
    let venue = vault
        .venues
        .get(venue_index as usize)
        .ok_or(VaultError::VenueNotRegistered)?;
    require!(venue.kind == kind, VaultError::VenueKindMismatch);
    let asset_index = vault.slot_index(&asset_mint)?;
    require!(
        vault.positions.len() < MAX_POSITIONS as usize,
        VaultError::TooManyPositions
    );
    require!(
        vault
            .positions
            .iter()
            .all(|position| position.venue_state != state.key()),
        VaultError::PositionAlreadyRegistered
    );
    let snapshot = adapters::snapshot(kind, state)?;
    require_keys_eq!(
        snapshot.liquidity_mint,
        asset_mint,
        VaultError::VenueAssetMismatch
    );
    require!(
        snapshot.receipt_mint == receipt_mint,
        VaultError::VenueAccountMismatch
    );
    let rate = math::rate_from(snapshot.total_underlying, snapshot.total_units)
        .ok_or(VaultError::MathOverflow)?;

    let position_index = vault.positions.len() as u8;
    vault.positions.push(Position {
        asset_index: asset_index as u8,
        venue_index,
        venue_state: state.key(),
        receipt,
        staging,
        units: 0,
        rate,
        rate_updated_at: Clock::get()?.unix_timestamp,
        available: snapshot.available,
        impaired: false,
        peak_rate: rate,
    });
    emit!(PositionAdded {
        vault: vault_key,
        position_index,
        venue_index,
        mint: asset_mint,
        venue_state: state.key(),
        receipt,
    });
    Ok(())
}

pub fn add_ctoken_position(ctx: Context<AddCTokenPosition>, venue_index: u8) -> Result<()> {
    let vault_key = ctx.accounts.vault.key();
    let state = ctx.accounts.venue_state.to_account_info();
    let receipt = ctx.accounts.receipt.key();
    let staging = ctx.accounts.staging.key();
    let asset_mint = ctx.accounts.asset_mint.key();
    let receipt_mint = ctx.accounts.receipt_mint.key();
    push_position(
        &mut ctx.accounts.vault,
        vault_key,
        venue_index,
        VenueKind::MockCToken,
        asset_mint,
        &state,
        receipt,
        staging,
        Some(receipt_mint),
    )
}

pub fn add_share_position(ctx: Context<AddSharePosition>, venue_index: u8) -> Result<()> {
    let vault_key = ctx.accounts.vault.key();
    let index_seed = [venue_index];
    let bump_seed = [ctx.bumps.venue_authority];
    let seeds: &[&[u8]] = &[VENUE_AUTH_SEED, vault_key.as_ref(), &index_seed, &bump_seed];
    mock_share_lending::cpi::init_account(CpiContext::new_with_signer(
        ctx.accounts.venue_program.key(),
        mock_share_lending::cpi::accounts::InitAccount {
            payer: ctx.accounts.admin.to_account_info(),
            owner: ctx.accounts.venue_authority.to_account_info(),
            bank: ctx.accounts.venue_state.to_account_info(),
            lending_account: ctx.accounts.lending_account.to_account_info(),
            system_program: ctx.accounts.system_program.to_account_info(),
        },
        &[seeds],
    ))?;

    let state = ctx.accounts.venue_state.to_account_info();
    let receipt = ctx.accounts.lending_account.key();
    let staging = ctx.accounts.staging.key();
    let asset_mint = ctx.accounts.asset_mint.key();
    push_position(
        &mut ctx.accounts.vault,
        vault_key,
        venue_index,
        VenueKind::MockShares,
        asset_mint,
        &state,
        receipt,
        staging,
        None,
    )
}

pub fn recognize_venue_loss(
    ctx: Context<RecognizeVenueLoss>,
    position_index: u8,
    min_rate: u64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let vault_key = ctx.accounts.vault.key();
    let vault = &mut ctx.accounts.vault;
    let index = position_index as usize;
    require!(
        index < vault.positions.len(),
        VaultError::PositionNotRegistered
    );
    let kind = vault.venues[vault.positions[index].venue_index as usize].kind;
    let asset_mint = vault.assets[vault.positions[index].asset_index as usize].mint;
    let position = &mut vault.positions[index];
    require_keys_eq!(
        ctx.accounts.venue_state.key(),
        position.venue_state,
        VaultError::VenueAccountMismatch
    );
    let snapshot = adapters::snapshot(kind, &ctx.accounts.venue_state.to_account_info())?;
    require_keys_eq!(
        snapshot.liquidity_mint,
        asset_mint,
        VaultError::VenueAssetMismatch
    );
    let venue_rate = math::rate_from(snapshot.total_underlying, snapshot.total_units)
        .ok_or(VaultError::MathOverflow)?;
    require!(venue_rate >= min_rate, VaultError::VenueRateBelowMinimum);

    if venue_rate < position.rate {
        position.rate = venue_rate;
        position.rate_updated_at = now;
    }
    position.peak_rate = venue_rate;
    position.available = snapshot.available;
    emit!(VenueLossRecognized {
        vault: vault_key,
        position_index,
        venue_rate,
        rate: position.rate,
    });
    Ok(())
}

pub fn sync(ctx: Context<SyncPosition>, position_index: u8) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let vault_key = ctx.accounts.vault.key();
    let index = position_index as usize;
    require!(
        index < ctx.accounts.vault.positions.len(),
        VaultError::PositionNotRegistered
    );
    require!(
        !ctx.accounts.vault.positions[index].impaired,
        VaultError::PositionImpaired
    );
    let state = ctx.accounts.venue_state.to_account_info();
    sync_position(&mut ctx.accounts.vault, vault_key, index, &state, now)?;
    Ok(())
}

/// `VenueOp` 계정을 어댑터 계정 묶음으로 바꿀 때 쓰는 소유 사본.
struct OpInfos<'info> {
    program: AccountInfo<'info>,
    state: AccountInfo<'info>,
    liquidity: AccountInfo<'info>,
    receipt_mint: AccountInfo<'info>,
    receipt: AccountInfo<'info>,
    staging: AccountInfo<'info>,
    authority: AccountInfo<'info>,
    asset_mint: AccountInfo<'info>,
    asset_token_program: AccountInfo<'info>,
    token_program: AccountInfo<'info>,
}

impl<'info> OpInfos<'info> {
    fn new(accounts: &VenueOp<'info>) -> Self {
        Self {
            program: accounts.venue_program.to_account_info(),
            state: accounts.venue_state.to_account_info(),
            liquidity: accounts.venue_liquidity.to_account_info(),
            receipt_mint: accounts.receipt_mint.to_account_info(),
            receipt: accounts.receipt.to_account_info(),
            staging: accounts.staging.to_account_info(),
            authority: accounts.venue_authority.to_account_info(),
            asset_mint: accounts.asset_mint.to_account_info(),
            asset_token_program: accounts.asset_token_program.to_account_info(),
            token_program: accounts.token_program.to_account_info(),
        }
    }

    fn venue_accounts(&self) -> VenueAccounts<'_, 'info> {
        VenueAccounts {
            program: &self.program,
            state: &self.state,
            liquidity: &self.liquidity,
            receipt_mint: &self.receipt_mint,
            receipt: &self.receipt,
            staging: &self.staging,
            authority: &self.authority,
            asset_mint: &self.asset_mint,
            asset_token_program: &self.asset_token_program,
            token_program: &self.token_program,
        }
    }
}

/// 포지션 위치를 확인하고 (포지션, 랜딩처) 사본을 돌려준다.
fn load_position(vault: &Vault, position_index: u8) -> Result<(Position, Venue)> {
    let position = vault
        .positions
        .get(position_index as usize)
        .ok_or(VaultError::PositionNotRegistered)?
        .clone();
    let venue = vault.venues[position.venue_index as usize].clone();
    Ok((position, venue))
}

pub fn allocate<'info>(
    ctx: Context<'info, VenueOp<'info>>,
    position_index: u8,
    amount: u64,
) -> Result<()> {
    require!(amount > 0, VaultError::ZeroAmount);
    let now = Clock::get()?.unix_timestamp;
    let vault_key = ctx.accounts.vault.key();
    let index = position_index as usize;
    let (position, venue) = load_position(&ctx.accounts.vault, position_index)?;
    let asset_index = position.asset_index as usize;
    require!(venue.deposits_enabled, VaultError::VenueDisabled);
    require!(!position.impaired, VaultError::PositionImpaired);
    {
        let slot = &ctx.accounts.vault.assets[asset_index];
        require_keys_eq!(
            ctx.accounts.reserve.key(),
            slot.reserve,
            VaultError::SlotAccountMismatch
        );
        require!(amount <= slot.balance, VaultError::BufferBelowTarget);
    }

    let infos = OpInfos::new(&ctx.accounts);
    let accounts = infos.venue_accounts();
    check_venue_accounts(&ctx.accounts.vault, &vault_key, index, &accounts)?;
    if !ctx.remaining_accounts.is_empty() {
        sync_all(
            &mut ctx.accounts.vault,
            vault_key,
            ctx.remaining_accounts,
            now,
        )?;
    }
    let snapshot = sync_position(
        &mut ctx.accounts.vault,
        vault_key,
        index,
        accounts.state,
        now,
    )?;
    let venue_rate = math::rate_from(snapshot.total_underlying, snapshot.total_units)
        .ok_or(VaultError::MathOverflow)?;
    // 반영되지 않은 손실이 있는 랜딩처에 보내면 새 영수증이 손실 전 저장값으로 장부에 오른다.
    require_rate_not_fallen(&ctx.accounts.vault.positions[index], venue_rate)?;

    // 보관 계정 → 중간 계정. 금고 PDA 서명은 토큰 프로그램에만 넘긴다.
    let staging_before = ctx.accounts.staging.amount;
    let admin = ctx.accounts.vault.admin;
    let vault_seeds: &[&[u8]] = &[VAULT_SEED, admin.as_ref(), &[ctx.accounts.vault.bump]];
    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.asset_token_program.key(),
            TransferChecked {
                from: ctx.accounts.reserve.to_account_info(),
                mint: ctx.accounts.asset_mint.to_account_info(),
                to: ctx.accounts.staging.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            },
            &[vault_seeds],
        ),
        amount,
        ctx.accounts.asset_mint.decimals,
    )?;
    ctx.accounts.staging.reload()?;
    require!(
        ctx.accounts.staging.amount == staging_before + amount,
        VaultError::TransferFeeNotSupported
    );

    // 중간 계정 → 랜딩처. 랜딩처 권한 PDA만 서명한다.
    let (index_seed, bump_seed) = venue_seed_parts(&ctx.accounts.vault, index);
    let venue_seeds: &[&[u8]] = &[VENUE_AUTH_SEED, vault_key.as_ref(), &index_seed, &bump_seed];
    let units_before = adapters::receipt_units(venue.kind, &accounts)?;
    adapters::deposit(venue.kind, &accounts, amount, &[venue_seeds])?;
    ctx.accounts.staging.reload()?;
    require!(
        ctx.accounts.staging.amount == staging_before,
        VaultError::VenueTamperedAccount
    );
    let minted = adapters::receipt_units(venue.kind, &accounts)?
        .checked_sub(units_before)
        .ok_or(VaultError::VenueTamperedAccount)?;
    require!(minted > 0, VaultError::VenueShortPaid);
    adapters::check_untouched(venue.kind, &accounts)?;
    sync_position(
        &mut ctx.accounts.vault,
        vault_key,
        index,
        accounts.state,
        now,
    )?;

    let vault = &mut ctx.accounts.vault;
    let rate = vault.positions[index].rate;
    // 받은 영수증의 장부 가치가 보낸 양보다 랜딩처 반올림(영수증 1단위 가치 + 1) 넘게 작으면 거절.
    let booked = math::units_value(minted, rate, Rounding::Down).ok_or(VaultError::MathOverflow)?;
    let slack = math::units_value(1, rate, Rounding::Up)
        .and_then(|one| one.checked_add(1))
        .ok_or(VaultError::MathOverflow)?;
    require!(
        booked.saturating_add(slack) >= amount,
        VaultError::VenueShortPaid
    );
    vault.assets[asset_index].balance -= amount;
    vault.positions[index].units = vault.positions[index]
        .units
        .checked_add(minted)
        .ok_or(VaultError::MathOverflow)?;

    require!(vault.prices_fresh(now), VaultError::StalePrice);
    require!(vault.rates_fresh(now), VaultError::StaleRate);
    let nav = vault.nav(Rounding::Down)?;
    let venue_value_ceil = venue_value(vault, position.venue_index, Rounding::Up)?;
    require!(
        math::within_weight_cap(venue_value_ceil, nav, venue.max_weight_bps),
        VaultError::VenueCapExceeded
    );
    let holding_ceil = vault.holding(asset_index, Rounding::Up)?;
    require!(
        math::buffer_ok(
            vault.assets[asset_index].balance,
            holding_ceil,
            vault.buffer_bps
        ),
        VaultError::BufferBelowTarget
    );

    emit!(Allocated {
        vault: vault_key,
        position_index,
        amount,
        units: minted,
        nav,
    });
    Ok(())
}

pub fn deallocate<'info>(
    ctx: Context<'info, VenueOp<'info>>,
    position_index: u8,
    units: u64,
) -> Result<()> {
    require!(units > 0, VaultError::ZeroAmount);
    let now = Clock::get()?.unix_timestamp;
    let vault_key = ctx.accounts.vault.key();
    let index = position_index as usize;
    let (position, venue) = load_position(&ctx.accounts.vault, position_index)?;
    let asset_index = position.asset_index as usize;
    require!(units <= position.units, VaultError::UnitsExceedPosition);
    require_keys_eq!(
        ctx.accounts.reserve.key(),
        ctx.accounts.vault.assets[asset_index].reserve,
        VaultError::SlotAccountMismatch
    );

    let infos = OpInfos::new(&ctx.accounts);
    let accounts = infos.venue_accounts();
    check_venue_accounts(&ctx.accounts.vault, &vault_key, index, &accounts)?;
    if !position.impaired {
        let snapshot = sync_position(
            &mut ctx.accounts.vault,
            vault_key,
            index,
            accounts.state,
            now,
        )?;
        let venue_rate = math::rate_from(snapshot.total_underlying, snapshot.total_units)
            .ok_or(VaultError::MathOverflow)?;
        require_rate_not_fallen(&ctx.accounts.vault.positions[index], venue_rate)?;
    }
    let drop = booked_drop(&ctx.accounts.vault.positions[index], units)?;

    let (index_seed, bump_seed) = venue_seed_parts(&ctx.accounts.vault, index);
    let venue_seeds: &[&[u8]] = &[VENUE_AUTH_SEED, vault_key.as_ref(), &index_seed, &bump_seed];
    let reserve_info = ctx.accounts.reserve.to_account_info();
    let credited =
        withdraw_to_reserve(venue.kind, &accounts, &reserve_info, units, &[venue_seeds])?;
    // 손상 표시된 포지션은 장부 가치 0으로 보므로 무엇을 돌려받든 이익이다.
    if !position.impaired {
        require!(
            credited.saturating_add(1) >= drop,
            VaultError::VenueShortPaid
        );
    }

    let vault = &mut ctx.accounts.vault;
    vault.positions[index].units -= units;
    vault.assets[asset_index].balance = vault.assets[asset_index]
        .balance
        .checked_add(credited)
        .ok_or(VaultError::MathOverflow)?;
    if !position.impaired {
        sync_position(vault, vault_key, index, accounts.state, now)?;
    }

    emit!(Deallocated {
        vault: vault_key,
        position_index,
        units,
        amount: credited,
    });
    Ok(())
}

// ------------------------------------------------------------- accounts

#[derive(Accounts)]
#[instruction(venue_index: u8)]
pub struct AddCTokenPosition<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.admin.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mint::token_program = asset_token_program)]
    pub asset_mint: Box<InterfaceAccount<'info, Mint>>,
    /// CHECK: 준비금 계정. 어댑터가 소유 프로그램과 계정 배치를 확인하고 자산 mint를 대조한다.
    pub venue_state: UncheckedAccount<'info>,
    /// 준비금의 영수증 mint. 준비금에 적힌 값과 같은지 본문에서 확인한다.
    #[account(mint::token_program = token_program)]
    pub receipt_mint: Box<InterfaceAccount<'info, Mint>>,
    /// CHECK: 랜딩처 권한 PDA. 데이터가 없고 서명에만 쓴다.
    #[account(seeds = [VENUE_AUTH_SEED, vault.key().as_ref(), &[venue_index]], bump)]
    pub venue_authority: UncheckedAccount<'info>,
    #[account(
        init,
        payer = admin,
        seeds = [RECEIPT_SEED, vault.key().as_ref(), venue_state.key().as_ref()],
        bump,
        token::mint = receipt_mint,
        token::authority = venue_authority,
        token::token_program = token_program
    )]
    pub receipt: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        init,
        payer = admin,
        seeds = [STAGE_SEED, vault.key().as_ref(), venue_state.key().as_ref()],
        bump,
        token::mint = asset_mint,
        token::authority = venue_authority,
        token::token_program = asset_token_program
    )]
    pub staging: Box<InterfaceAccount<'info, TokenAccount>>,
    pub asset_token_program: Interface<'info, TokenInterface>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(venue_index: u8)]
pub struct AddSharePosition<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.admin.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mint::token_program = asset_token_program)]
    pub asset_mint: Box<InterfaceAccount<'info, Mint>>,
    /// CHECK: 은행 계정. 어댑터가 소유 프로그램과 계정 배치를 확인하고 자산 mint를 대조한다.
    pub venue_state: UncheckedAccount<'info>,
    /// CHECK: 랜딩처가 만들 대출 계정. 주소는 랜딩처 프로그램이 seed로 확인한다.
    #[account(mut)]
    pub lending_account: UncheckedAccount<'info>,
    /// CHECK: 랜딩처 권한 PDA. 데이터가 없고 서명에만 쓴다.
    #[account(seeds = [VENUE_AUTH_SEED, vault.key().as_ref(), &[venue_index]], bump)]
    pub venue_authority: UncheckedAccount<'info>,
    #[account(
        init,
        payer = admin,
        seeds = [STAGE_SEED, vault.key().as_ref(), venue_state.key().as_ref()],
        bump,
        token::mint = asset_mint,
        token::authority = venue_authority,
        token::token_program = asset_token_program
    )]
    pub staging: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: 몫형 랜딩처 프로그램.
    #[account(address = mock_share_lending::ID)]
    pub venue_program: UncheckedAccount<'info>,
    pub asset_token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SyncPosition<'info> {
    #[account(mut, seeds = [VAULT_SEED, vault.admin.as_ref()], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: 포지션의 상태 계정과 같은지 본문에서 확인하고, 어댑터가 소유 프로그램과 배치를 확인한다.
    pub venue_state: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct RecognizeVenueLoss<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.admin.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized
    )]
    pub vault: Box<Account<'info, Vault>>,
    /// CHECK: 포지션의 상태 계정과 같은지 본문에서 확인하고, 어댑터가 소유 프로그램과 배치를 확인한다.
    pub venue_state: UncheckedAccount<'info>,
}

/// `allocate`와 `deallocate`. remaining accounts에 포지션 순서대로 상태 계정을 넣으면
/// 모든 포지션의 교환비를 그 자리에서 동기화한다(비우면 저장된 교환비가 신선해야 한다).
#[derive(Accounts)]
pub struct VenueOp<'info> {
    pub allocator: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.admin.as_ref()],
        bump = vault.bump,
        has_one = allocator @ VaultError::NotAllocator
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mint::token_program = asset_token_program)]
    pub asset_mint: Box<InterfaceAccount<'info, Mint>>,
    /// 슬롯의 보관 계정과 같은지는 본문에서 확인한다.
    #[account(mut, token::mint = asset_mint, token::token_program = asset_token_program)]
    pub reserve: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: 등록된 랜딩처 프로그램과 같은지 본문에서 확인한다.
    pub venue_program: UncheckedAccount<'info>,
    /// CHECK: 포지션의 상태 계정과 같은지 본문에서 확인한다.
    #[account(mut)]
    pub venue_state: UncheckedAccount<'info>,
    /// CHECK: 랜딩처 유동성 계정. 랜딩처 프로그램이 자기 상태 계정과 대조한다.
    #[account(mut)]
    pub venue_liquidity: UncheckedAccount<'info>,
    /// CHECK: 영수증 mint(cToken형). 랜딩처 프로그램이 대조한다. 몫형은 쓰지 않는다.
    #[account(mut)]
    pub receipt_mint: UncheckedAccount<'info>,
    /// CHECK: 포지션의 영수증 계정과 같은지 본문에서 확인한다.
    #[account(mut)]
    pub receipt: UncheckedAccount<'info>,
    /// 포지션의 중간 계정과 같은지는 본문에서 확인한다.
    #[account(mut, token::mint = asset_mint, token::token_program = asset_token_program)]
    pub staging: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: 랜딩처 권한 PDA. 주소를 본문에서 확인한다.
    pub venue_authority: UncheckedAccount<'info>,
    pub asset_token_program: Interface<'info, TokenInterface>,
    pub token_program: Program<'info, Token>,
}

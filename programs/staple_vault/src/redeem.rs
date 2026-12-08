//! 상환. 버퍼 경로(`redeem`)와 랜딩처 경로(`redeem_with_venues`)가 같은 계산을 쓴다.
//!
//! 자산 X의 몫 = floor(H_X × 태운 지분 ÷ 총 지분). H_X는 버퍼 + 포지션 평가액이고, 포지션
//! 교환비는 상환 명령이 그 자리에서 랜딩처 장부를 읽어 갱신한다. 몫을 잴 때는 포지션마다
//! min(저장값, 랜딩처 지금 교환비)를 쓴다(관리자가 반영하지 않은 손실을 먼저 상환하는 사람이
//! 피하지 못하게). 가격(USD·SOL)은 쓰지 않는다.
//!
//! remaining accounts
//! 1. 슬롯 순서대로 슬롯마다 `[자산 mint, 보관 계정(쓰기), 받는 토큰 계정(쓰기)]`
//! 2. 포지션 순서대로 포지션마다 랜딩처 상태 계정 하나(포지션이 없으면 없다)
//! 3. (`redeem_with_venues`만) leg마다 `LEG_ACCOUNTS`개. 순서는 `constants.rs`에 있다.
//!
//! leg 처리: 버퍼가 그 자산 몫보다 모자라면 먼저 랜딩처에서 모자란 만큼 빼 버퍼에 넣는다.
//! 랜딩처 가용 유동성이 모자라면(사용률 100% 등) 남은 몫을 그 처의 영수증으로 넘긴다
//! (옮길 수 있는 영수증일 때만). 그래도 모자라면 거절한다.
//!
//! 반올림과 비용
//! - 랜딩처 출금은 랜딩처 쪽으로 끝수를 버린다. 그 손실(장부 감소 − 받은 양)은 상환자 몫에서 뺀다.
//!   장부 감소는 빼낸 영수증의 저장값 가치를 올림해 잰다. 내림 차이(`booked_drop`)로 재면 보유량의
//!   유리수 값이 1단위 미만만큼 남은 보유자 쪽에서 빠질 수 있다.
//! - in-kind 영수증 수는 랜딩처의 지금 장부 교환비로 세고 내림한다. 저장된 교환비는 상승 속도
//!   상한 때문에 실제보다 낮을 수 있어 그 값으로 세면 상환자가 남은 보유자 몫까지 가져간다.
//!   몫에서는 영수증의 랜딩처 가치와 장부 감소분 중 큰 쪽을 뺀다. 영수증 두 단위 가치 + 1에
//!   못 미치는 끝수는 금고에 남는다.
//! - leg는 랜딩처 교환비가 지금까지 본 최고값(`peak_rate`)보다 낮으면 거절한다(`VenueRateFell`).
//!   교환비를 잠깐 낮춰 출금에 영수증을 더 태우게 하거나 in-kind로 더 받아 가지 못하게.
//! - 마지막에 자산마다 H_after × 총지분_before >= H_before × 총지분_after를 검사한다.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Burn, TransferChecked};

use crate::adapters::{self, VenueAccounts};
use crate::constants::*;
use crate::error::VaultError;
use crate::events::*;
use crate::math::{self, Rounding};
use crate::state::{Position, Vault, VenueKind};
use crate::venues::{
    check_venue_accounts, require_rate_not_fallen, sync_all, venue_seed_parts, withdraw_to_reserve,
};
use crate::Redeem;

/// 자산별 상환 진행 상태.
struct Owed {
    /// 아직 내줄 몫(자산 최소 단위).
    owed: Vec<u64>,
    /// in-kind로 넘겨 몫에서 뺀 양(자산 최소 단위).
    in_kind: Vec<u64>,
    /// in-kind 내림 끝수로 남겨도 되는 최대 부족분.
    dust: Vec<u64>,
}

pub fn redeem_core<'info>(
    ctx: Context<'info, Redeem<'info>>,
    shares: u64,
    min_amounts_out: Vec<u64>,
    with_venues: bool,
) -> Result<()> {
    require!(shares > 0, VaultError::ZeroAmount);

    let now = Clock::get()?.unix_timestamp;
    let vault_key = ctx.accounts.vault.key();
    let user_key = ctx.accounts.user.key();
    let slot_count = ctx.accounts.vault.assets.len();
    let position_count = ctx.accounts.vault.positions.len();
    let fixed = slot_count * 3 + position_count;
    let remaining = ctx.remaining_accounts;
    let legs_fit = with_venues
        && remaining.len() >= fixed
        && (remaining.len() - fixed) % LEG_ACCOUNTS as usize == 0;
    require!(
        remaining.len() == fixed || legs_fit,
        VaultError::InvalidRemainingAccounts
    );
    require!(
        min_amounts_out.is_empty() || min_amounts_out.len() == slot_count,
        VaultError::InvalidMinAmounts
    );
    let (slot_accounts, rest) = remaining.split_at(slot_count * 3);
    let (venue_states, legs) = rest.split_at(position_count);

    for (index, accounts) in slot_accounts.chunks_exact(3).enumerate() {
        let slot = &ctx.accounts.vault.assets[index];
        require_keys_eq!(
            accounts[0].key(),
            slot.mint,
            VaultError::SlotAccountMismatch
        );
        require_keys_eq!(
            accounts[1].key(),
            slot.reserve,
            VaultError::SlotAccountMismatch
        );
    }

    let venue_rates = sync_all(&mut ctx.accounts.vault, vault_key, venue_states, now)?;
    // 상환 몫은 포지션마다 min(저장값, 랜딩처 지금 교환비)로 잰다. 동기화는 하락을 반영하지
    // 않으므로(`venues::sync_position`), 이렇게 해야 관리자가 손실을 반영하기 전에 먼저 상환하는
    // 사람이 손실 전 장부가로 버퍼를 가져가지 못한다. 랜딩처 교환비를 잠깐 낮추면 그 트랜잭션의
    // 상환자만 덜 받는다. 저장값에는 쓰지 않는다.
    let pay_rates: Vec<u64> = ctx
        .accounts
        .vault
        .positions
        .iter()
        .zip(venue_rates.iter())
        .map(|(position, venue_rate)| position.rate.min(*venue_rate))
        .collect();

    let total_shares = ctx.accounts.vault.total_shares;
    let mut holdings_before: Vec<u64> = Vec::with_capacity(slot_count);
    let mut state = Owed {
        owed: Vec::with_capacity(slot_count),
        in_kind: vec![0; slot_count],
        dust: vec![0; slot_count],
    };
    for index in 0..slot_count {
        let payable = ctx
            .accounts
            .vault
            .holding_at(index, Rounding::Down, &pay_rates)?;
        let amount =
            math::redeem_amount(payable, shares, total_shares).ok_or(VaultError::MathOverflow)?;
        holdings_before.push(ctx.accounts.vault.holding(index, Rounding::Down)?);
        state.owed.push(amount);
    }
    require!(
        state.owed.iter().any(|amount| *amount > 0),
        VaultError::NothingToRedeem
    );

    let token_program = ctx.accounts.token_program.to_account_info();
    let token_2022_program = ctx.accounts.token_2022_program.to_account_info();
    for leg in legs.chunks_exact(LEG_ACCOUNTS as usize) {
        settle_leg(
            &mut ctx.accounts.vault,
            vault_key,
            user_key,
            leg,
            slot_accounts,
            &token_program,
            &token_2022_program,
            &mut state,
        )?;
    }

    let mut amounts_out: Vec<u64> = Vec::with_capacity(slot_count);
    for index in 0..slot_count {
        let balance = ctx.accounts.vault.assets[index].balance;
        let mut cash = state.owed[index];
        if cash > balance {
            if cash - balance > state.dust[index] {
                return if with_venues {
                    err!(VaultError::InsufficientLiquidity)
                } else {
                    err!(VaultError::InsufficientBuffer)
                };
            }
            cash = balance;
        }
        amounts_out.push(cash);
    }
    for (index, minimum) in min_amounts_out.iter().enumerate() {
        let delivered = amounts_out[index]
            .checked_add(state.in_kind[index])
            .ok_or(VaultError::MathOverflow)?;
        require!(delivered >= *minimum, VaultError::SlippageExceeded);
    }

    token_interface::burn(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Burn {
                mint: ctx.accounts.share_mint.to_account_info(),
                from: ctx.accounts.user_share.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        shares,
    )?;

    let vault = &mut ctx.accounts.vault;
    vault.total_shares = total_shares
        .checked_sub(shares)
        .ok_or(VaultError::MathOverflow)?;
    for (slot, amount) in vault.assets.iter_mut().zip(amounts_out.iter()) {
        slot.balance = slot
            .balance
            .checked_sub(*amount)
            .ok_or(VaultError::MathOverflow)?;
    }

    let signer_seeds: &[&[u8]] = &[VAULT_SEED, vault.admin.as_ref(), &[vault.bump]];
    for (index, accounts) in slot_accounts.chunks_exact(3).enumerate() {
        let amount = amounts_out[index];
        if amount == 0 {
            continue;
        }
        let mint_info = &accounts[0];
        // 자산 mint를 소유한 토큰 프로그램으로 보낸다. 등록할 때 두 프로그램 중 하나임을 확인했다.
        let token_program_id = if *mint_info.owner == ctx.accounts.token_2022_program.key() {
            ctx.accounts.token_2022_program.key()
        } else {
            ctx.accounts.token_program.key()
        };
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                token_program_id,
                TransferChecked {
                    from: accounts[1].clone(),
                    mint: mint_info.clone(),
                    to: accounts[2].clone(),
                    authority: vault.to_account_info(),
                },
                &[signer_seeds],
            ),
            amount,
            vault.assets[index].decimals,
        )?;
    }

    // 남은 보유자의 지분 1개당 보유량이 자산마다 줄지 않았는지 프로그램이 직접 확인한다.
    for (index, before) in holdings_before.iter().enumerate() {
        let after = vault.holding(index, Rounding::Down)?;
        require!(
            math::per_share_not_lower(*before, total_shares, after, vault.total_shares),
            VaultError::RedeemInvariantBroken
        );
    }

    emit!(Redeemed {
        vault: vault_key,
        user: user_key,
        shares_in: shares,
        total_shares: vault.total_shares,
        amounts_out,
    });
    Ok(())
}

/// leg에서 쓸 랜딩처 장부를 다시 읽는다. 교환비가 지금까지 본 최고값보다 낮으면 거절한다.
fn leg_snapshot(
    kind: VenueKind,
    accounts: &VenueAccounts,
    position: &Position,
) -> Result<adapters::Snapshot> {
    let snapshot = adapters::snapshot(kind, accounts.state)?;
    let venue_rate = math::rate_from(snapshot.total_underlying, snapshot.total_units)
        .ok_or(VaultError::MathOverflow)?;
    require_rate_not_fallen(position, venue_rate)?;
    Ok(snapshot)
}

/// leg 하나: 그 포지션 자산의 버퍼 부족분을 랜딩처 출금으로, 그래도 모자라면 in-kind로 채운다.
#[allow(clippy::too_many_arguments)]
fn settle_leg<'info>(
    vault: &mut Vault,
    vault_key: Pubkey,
    user_key: Pubkey,
    leg: &[AccountInfo<'info>],
    slot_accounts: &[AccountInfo<'info>],
    token_program: &AccountInfo<'info>,
    token_2022_program: &AccountInfo<'info>,
    state: &mut Owed,
) -> Result<()> {
    let index = vault
        .positions
        .iter()
        .position(|position| position.receipt == leg[4].key())
        .ok_or(VaultError::PositionNotRegistered)?;
    require!(
        !vault.positions[index].impaired,
        VaultError::PositionImpaired
    );
    let kind = vault.venues[vault.positions[index].venue_index as usize].kind;
    let asset = vault.positions[index].asset_index as usize;
    let asset_mint = &slot_accounts[asset * 3];
    let reserve = &slot_accounts[asset * 3 + 1];
    let asset_token_program = if *asset_mint.owner == token_2022_program.key() {
        token_2022_program
    } else {
        token_program
    };
    let accounts = VenueAccounts {
        program: &leg[0],
        state: &leg[1],
        liquidity: &leg[2],
        receipt_mint: &leg[3],
        receipt: &leg[4],
        staging: &leg[5],
        authority: &leg[6],
        asset_mint,
        asset_token_program,
        token_program,
    };
    check_venue_accounts(vault, &vault_key, index, &accounts)?;
    let (index_seed, bump_seed) = venue_seed_parts(vault, index);
    let seeds: &[&[u8]] = &[VENUE_AUTH_SEED, vault_key.as_ref(), &index_seed, &bump_seed];

    let mut units_withdrawn = 0;
    let mut amount_withdrawn = 0;
    let shortfall = state.owed[asset].saturating_sub(vault.assets[asset].balance);
    if shortfall > 0 && vault.positions[index].units > 0 {
        // 앞선 leg가 같은 랜딩처를 바꿨을 수 있으므로 지금 값을 다시 읽는다.
        let snapshot = leg_snapshot(kind, &accounts, &vault.positions[index])?;
        let (total, supply) = (snapshot.total_underlying, snapshot.total_units);
        let need = math::units_to_cover(shortfall, total, supply).unwrap_or(u64::MAX);
        let liquid = math::units_worth_at_most(snapshot.available, total, supply).unwrap_or(0);
        let units = need.min(liquid).min(vault.positions[index].units);
        if units > 0 {
            let drop = math::units_value(units, vault.positions[index].rate, Rounding::Up)
                .ok_or(VaultError::MathOverflow)?;
            let credited = withdraw_to_reserve(kind, &accounts, reserve, units, &[seeds])?;
            vault.positions[index].units -= units;
            vault.assets[asset].balance = vault.assets[asset]
                .balance
                .checked_add(credited)
                .ok_or(VaultError::MathOverflow)?;
            state.owed[asset] = state.owed[asset].saturating_sub(drop.saturating_sub(credited));
            units_withdrawn = units;
            amount_withdrawn = credited;
        }
    }

    let mut units_in_kind = 0;
    let mut value_in_kind = 0;
    let shortfall = state.owed[asset].saturating_sub(vault.assets[asset].balance);
    if shortfall > 0 && adapters::supports_in_kind(kind) && vault.positions[index].units > 0 {
        let snapshot = leg_snapshot(kind, &accounts, &vault.positions[index])?;
        let (total, supply) = (snapshot.total_underlying, snapshot.total_units);
        // 이 교환비는 동기화된 저장값 이상이고 모자란 양은 정수이므로, 영수증 가치와
        // 장부 감소분(저장값으로 잰 가치, 올림) 모두 모자란 양 이하다. 아래 `checked_sub`는 넘치지 않는다.
        let units = math::units_worth_at_most(shortfall, total, supply)
            .unwrap_or(0)
            .min(vault.positions[index].units);
        if units > 0 {
            let drop = math::units_value(units, vault.positions[index].rate, Rounding::Up)
                .ok_or(VaultError::MathOverflow)?;
            let worth = math::venue_units_value(units, total, supply, Rounding::Down)
                .ok_or(VaultError::MathOverflow)?;
            let settled = worth.max(drop);
            adapters::transfer_in_kind(kind, &accounts, &leg[7], units, &[seeds])?;
            adapters::check_untouched(kind, &accounts)?;
            vault.positions[index].units -= units;
            state.owed[asset] = state.owed[asset]
                .checked_sub(settled)
                .ok_or(VaultError::MathOverflow)?;
            state.in_kind[asset] = state.in_kind[asset]
                .checked_add(settled)
                .ok_or(VaultError::MathOverflow)?;
            units_in_kind = units;
            value_in_kind = settled;
        }
        let one_unit = math::venue_units_value(1, total, supply, Rounding::Up)
            .ok_or(VaultError::MathOverflow)?;
        let dust = one_unit
            .checked_mul(2)
            .and_then(|value| value.checked_add(1))
            .ok_or(VaultError::MathOverflow)?;
        state.dust[asset] = state.dust[asset].max(dust);
    }

    emit!(VenueLegSettled {
        vault: vault_key,
        user: user_key,
        position_index: index as u8,
        units_withdrawn,
        amount_withdrawn,
        units_in_kind,
        value_in_kind,
    });
    Ok(())
}

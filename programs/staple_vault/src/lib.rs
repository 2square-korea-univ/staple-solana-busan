//! STAPLE 금고 (Solana MVP)
//!
//! 여러 자산을 금고 하나에 맡기고 STAPLE 지분 토큰 하나로 돌려받는다.
//! 스테이블코인과 부산 실물자산(RWA) 토큰을 같은 자산 슬롯에 담는다.
//!
//! 흐름
//! 1. 관리자가 금고를 만들고(`initialize_vault`) 자산을 등록한다(`register_asset`).
//! 2. 사용자가 자산을 예치하면 가치만큼 STAPLE을 받는다(`deposit`).
//! 3. 사용자가 STAPLE을 태우면 금고의 모든 자산을 지분 비율대로 받는다(`redeem`).
//! 4. 누구나 NAV를 조회한다(`nav`).
//! 5. 시연용: 관리자가 모의 토큰 faucet을 열고(`open_faucet`), 누구나 지갑당 한 번 받는다
//!    (`claim_faucet`). 금고 회계와는 관계가 없다.
//!
//! 단위
//! - 가격: 토큰 1개의 USD 값 × 10^8
//! - 가치·NAV: USD × 10^6
//! - STAPLE 지분: 10^6 최소 단위
//! - 자산 수량: 그 자산 mint의 최소 단위
//!
//! 반올림은 항상 금고에 유리한 쪽이다. 방향별 표는 `math.rs`에 있다.
//!
//! 신뢰 가정 (MVP)
//! - 가격은 관리자가 쓴 값을 그대로 쓴다. 관리자가 틀린 가격을 쓰면 예치자는 지분을 싸게
//!   또는 비싸게 받는다. 피해 크기는 자산별 예치 한도와 비중 한도, 가격 유효 시간으로 묶는다.
//! - 상환은 가격을 쓰지 않고 장부 수량의 지분 비율만 쓴다. 관리자 명령에는 상환을 끄거나
//!   상환 수량을 바꾸거나 예치된 자산을 꺼내는 것이 없다. 아래 두 가정이 깨지면 이 보장도
//!   깨진다.
//! - 자산 발행자를 믿는다. 발행자가 보관 계정을 동결하거나 Token-2022 확장(Pausable,
//!   PermanentDelegate, transfer hook)으로 전송을 막거나 보관 계정에서 토큰을 빼 가면 그
//!   자산의 전송이 실패하고, 바스켓 상환 전체가 실패한다. 전송 수수료를 올리면 받는 수량이
//!   줄어든다. 어떤 자산을 등록할지는 관리자가 고르고 `register_asset`은 mint의 동결 권한과
//!   확장을 보지 않는다. 그래서 관리자가 동결 권한을 가진 자산을 등록하면 관리자가 상환을
//!   막을 수 있다. 메인넷 전에 등록할 수 있는 자산의 확장을 제한한다.
//! - 프로그램 업그레이드 권한은 배포 키에 있다. 그 키는 위 규칙을 포함해 프로그램을 바꿀 수
//!   있다. 메인넷 전에 업그레이드 권한을 다중서명으로 옮기고, 감사 뒤에는 잠근다.
//! - Pyth 연동은 자리만 있다. 슬롯의 `pyth_feed_id`를 저장하지만 읽지 않는다. 연동할 때는
//!   `set_price`를 "Pyth 가격 계정을 검증해 가격을 쓰는 명령"으로 바꾸면 되고, 예치와 NAV는
//!   저장된 가격과 갱신 시각만 읽으므로 그대로다.

use anchor_lang::prelude::*;
use anchor_spl::token::Token;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{
    self, Burn, Mint, MintTo, TokenAccount, TokenInterface, TransferChecked,
};

pub mod constants;
pub mod error;
pub mod events;
pub mod math;
pub mod state;

use constants::*;
use error::VaultError;
use events::*;
use math::Rounding;
use state::{AssetSlot, Faucet, FaucetClaim, Vault};

declare_id!("B9Gvy3YbEPSicL6cxuWYXsJEjrqWde3VLLHQ8Byr7kc7");

#[program]
pub mod staple_vault {
    use super::*;

    /// 금고와 STAPLE 지분 mint를 만든다. 서명자가 관리자가 된다.
    ///
    /// - `max_price_age_secs`: 가격 유효 시간(초). 0은 거절한다.
    ///
    /// 금고 주소가 관리자 키에서 나오므로 관리자 한 명은 금고 하나만 만든다.
    pub fn initialize_vault(ctx: Context<InitializeVault>, max_price_age_secs: u32) -> Result<()> {
        require!(max_price_age_secs > 0, VaultError::InvalidPriceAge);

        let vault = &mut ctx.accounts.vault;
        vault.admin = ctx.accounts.admin.key();
        vault.share_mint = ctx.accounts.share_mint.key();
        vault.total_shares = 0;
        vault.max_price_age_secs = max_price_age_secs;
        vault.bump = ctx.bumps.vault;
        vault.assets = Vec::new();

        emit!(VaultInitialized {
            vault: vault.key(),
            admin: vault.admin,
            share_mint: vault.share_mint,
            max_price_age_secs,
        });
        Ok(())
    }

    /// 자산 슬롯을 추가하고 보관 계정을 만든다. 관리자만 부른다.
    ///
    /// - `params.price`: 토큰 1개의 USD 값 × 10^8. 0은 거절한다.
    /// - `params.deposit_cap`: 예치 한도(자산 최소 단위).
    /// - `params.max_weight_bps`: 비중 한도, 1~10_000.
    /// - `params.pyth_feed_id`: Pyth 피드 ID 자리. 없으면 0으로 채운다.
    /// - `params.is_rwa`: 실물자산 슬롯 표시.
    ///
    /// 한 번 등록한 슬롯은 지울 수 없다. 예치를 멈추려면 `set_asset_config`를 쓴다.
    pub fn register_asset(ctx: Context<RegisterAsset>, params: RegisterAssetParams) -> Result<()> {
        require!(params.price > 0, VaultError::ZeroPrice);
        require!(
            params.max_weight_bps > 0 && params.max_weight_bps <= BPS_DENOMINATOR,
            VaultError::InvalidWeightCap
        );

        let mint_key = ctx.accounts.asset_mint.key();
        let decimals = ctx.accounts.asset_mint.decimals;
        require!(
            decimals <= MAX_ASSET_DECIMALS,
            VaultError::UnsupportedDecimals
        );

        let vault = &mut ctx.accounts.vault;
        require_keys_neq!(mint_key, vault.share_mint, VaultError::ShareMintAsAsset);
        require!(
            vault.assets.len() < MAX_ASSETS as usize,
            VaultError::TooManyAssets
        );
        require!(
            vault.assets.iter().all(|slot| slot.mint != mint_key),
            VaultError::AssetAlreadyRegistered
        );

        let now = Clock::get()?.unix_timestamp;
        vault.assets.push(AssetSlot {
            mint: mint_key,
            reserve: ctx.accounts.reserve.key(),
            pyth_feed_id: params.pyth_feed_id,
            price: params.price,
            price_updated_at: now,
            deposit_cap: params.deposit_cap,
            balance: 0,
            max_weight_bps: params.max_weight_bps,
            decimals,
            deposits_enabled: true,
            is_rwa: params.is_rwa,
        });

        emit!(AssetRegistered {
            vault: vault.key(),
            mint: mint_key,
            reserve: ctx.accounts.reserve.key(),
            price: params.price,
            deposit_cap: params.deposit_cap,
            max_weight_bps: params.max_weight_bps,
            is_rwa: params.is_rwa,
        });
        Ok(())
    }

    /// 자산 가격을 쓴다. 관리자만 부른다. Pyth 연동 전까지의 가격 입력 경로다.
    ///
    /// - `mint`: 가격을 바꿀 자산.
    /// - `price`: 토큰 1개의 USD 값 × 10^8. 0은 거절한다.
    ///
    /// 가격 변화 폭에는 제한이 없다(신뢰 가정). 갱신 시각은 체인 시계로 기록한다.
    pub fn set_price(ctx: Context<AdminOnly>, mint: Pubkey, price: u64) -> Result<()> {
        require!(price > 0, VaultError::ZeroPrice);

        let vault = &mut ctx.accounts.vault;
        let vault_key = vault.key();
        let index = vault.slot_index(&mint)?;
        let now = Clock::get()?.unix_timestamp;

        let slot = &mut vault.assets[index];
        let old_price = slot.price;
        slot.price = price;
        slot.price_updated_at = now;

        emit!(PriceUpdated {
            vault: vault_key,
            mint,
            old_price,
            new_price: price,
            updated_at: now,
        });
        Ok(())
    }

    /// 자산의 예치 한도, 비중 한도, 예치 허용 여부를 바꾼다. 관리자만 부른다.
    ///
    /// 한도를 현재 수량보다 낮게 잡아도 이미 들어온 자산은 그대로다. 추가 예치만 막힌다.
    /// 상환에는 영향이 없다.
    pub fn set_asset_config(
        ctx: Context<AdminOnly>,
        mint: Pubkey,
        deposit_cap: u64,
        max_weight_bps: u16,
        deposits_enabled: bool,
    ) -> Result<()> {
        require!(
            max_weight_bps > 0 && max_weight_bps <= BPS_DENOMINATOR,
            VaultError::InvalidWeightCap
        );

        let vault = &mut ctx.accounts.vault;
        let vault_key = vault.key();
        let index = vault.slot_index(&mint)?;

        let slot = &mut vault.assets[index];
        slot.deposit_cap = deposit_cap;
        slot.max_weight_bps = max_weight_bps;
        slot.deposits_enabled = deposits_enabled;

        emit!(AssetConfigUpdated {
            vault: vault_key,
            mint,
            deposit_cap,
            max_weight_bps,
            deposits_enabled,
        });
        Ok(())
    }

    /// 자산을 예치하고 STAPLE 지분을 받는다.
    ///
    /// - `amount`: 보낼 수량(자산 최소 단위).
    /// - `min_shares_out`: 받을 지분의 하한. 이보다 적게 나오면 전체를 되돌린다.
    ///
    /// 지분 = 예치 가치(내림) × 지분 총량 ÷ 예치 전 NAV(올림), 내림.
    /// 첫 예치는 1 USD = 1 STAPLE이고 `DEAD_SHARES`만큼은 발행하지 않는다.
    ///
    /// 예치 가치는 보관 계정에 실제로 들어온 수량으로 계산한다. 전송 수수료가 붙는
    /// Token-2022 자산은 수수료를 뺀 수량만 인정된다.
    ///
    /// NAV에 들어가는 가격이 하나라도 유효 시간을 넘겼으면 거절한다.
    pub fn deposit(ctx: Context<Deposit>, amount: u64, min_shares_out: u64) -> Result<()> {
        require!(amount > 0, VaultError::ZeroAmount);

        let now = Clock::get()?.unix_timestamp;
        let vault = &ctx.accounts.vault;
        let mint_key = ctx.accounts.asset_mint.key();
        let index = vault.slot_index(&mint_key)?;
        let slot = &vault.assets[index];

        require_keys_eq!(
            ctx.accounts.reserve.key(),
            slot.reserve,
            VaultError::SlotAccountMismatch
        );
        require!(slot.deposits_enabled, VaultError::DepositsDisabled);
        require!(
            slot.price_is_fresh(now, vault.max_price_age_secs) && vault.prices_fresh(now),
            VaultError::StalePrice
        );

        let price = slot.price;
        let decimals = slot.decimals;
        let total_shares_before = vault.total_shares;
        let nav_before_ceil = vault.nav(Rounding::Up)?;

        let reserve_before = ctx.accounts.reserve.amount;
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.asset_token_program.key(),
                TransferChecked {
                    from: ctx.accounts.user_asset.to_account_info(),
                    mint: ctx.accounts.asset_mint.to_account_info(),
                    to: ctx.accounts.reserve.to_account_info(),
                    authority: ctx.accounts.user.to_account_info(),
                },
            ),
            amount,
            decimals,
        )?;
        ctx.accounts.reserve.reload()?;
        let received = ctx
            .accounts
            .reserve
            .amount
            .checked_sub(reserve_before)
            .ok_or(VaultError::MathOverflow)?;
        require!(received > 0, VaultError::ZeroAmount);

        let value_in = math::asset_value(received, price, decimals, Rounding::Down)
            .ok_or(VaultError::MathOverflow)?;
        let (shares_out, shares_added) =
            math::shares_for_deposit(value_in, total_shares_before, nav_before_ceil).ok_or(
                if total_shares_before == 0 {
                    VaultError::FirstDepositTooSmall
                } else {
                    VaultError::MathOverflow
                },
            )?;
        require!(shares_out > 0, VaultError::ZeroShares);
        require!(shares_out >= min_shares_out, VaultError::SlippageExceeded);

        let vault = &mut ctx.accounts.vault;
        vault.total_shares = total_shares_before
            .checked_add(shares_added)
            .ok_or(VaultError::MathOverflow)?;

        let slot = &mut vault.assets[index];
        slot.balance = slot
            .balance
            .checked_add(received)
            .ok_or(VaultError::MathOverflow)?;
        require!(
            slot.balance <= slot.deposit_cap,
            VaultError::DepositCapExceeded
        );
        let max_weight_bps = slot.max_weight_bps;
        let slot_value_ceil = math::asset_value(slot.balance, price, decimals, Rounding::Up)
            .ok_or(VaultError::MathOverflow)?;

        let nav_after = vault.nav(Rounding::Down)?;
        require!(
            math::within_weight_cap(slot_value_ceil, nav_after, max_weight_bps),
            VaultError::WeightCapExceeded
        );

        let signer_seeds: &[&[u8]] = &[VAULT_SEED, vault.admin.as_ref(), &[vault.bump]];
        token_interface::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.share_token_program.key(),
                MintTo {
                    mint: ctx.accounts.share_mint.to_account_info(),
                    to: ctx.accounts.user_share.to_account_info(),
                    authority: vault.to_account_info(),
                },
                &[signer_seeds],
            ),
            shares_out,
        )?;

        emit!(Deposited {
            vault: vault.key(),
            user: ctx.accounts.user.key(),
            mint: mint_key,
            amount_in: received,
            value_usd: value_in,
            shares_out,
            total_shares: vault.total_shares,
            nav_usd: nav_after,
        });
        Ok(())
    }

    /// STAPLE 지분을 태우고 금고의 모든 자산을 지분 비율대로 받는다.
    ///
    /// - `shares`: 태울 지분.
    /// - `min_amounts_out`: 슬롯 순서대로 받을 수량의 하한. 비우면 검사하지 않는다.
    ///
    /// 자산별 수량 = 장부 수량 × `shares` ÷ 지분 총량, 내림. 가격을 쓰지 않는다.
    /// 모든 자산의 수량이 0이면 거절한다(지분만 태우고 아무것도 못 받는 일을 막는다).
    ///
    /// remaining accounts: 슬롯 순서대로 슬롯마다 3개.
    /// `[자산 mint, 보관 계정(쓰기), 받는 토큰 계정(쓰기)]`
    /// 받는 계정의 소유자는 검사하지 않는다. 지분 주인이 받을 곳을 고른다.
    /// 수량이 0인 슬롯은 전송을 건너뛰지만 자리는 채워야 한다.
    pub fn redeem<'info>(
        ctx: Context<'info, Redeem<'info>>,
        shares: u64,
        min_amounts_out: Vec<u64>,
    ) -> Result<()> {
        require!(shares > 0, VaultError::ZeroAmount);

        let vault = &ctx.accounts.vault;
        let slot_count = vault.assets.len();
        require!(
            ctx.remaining_accounts.len() == slot_count * 3,
            VaultError::InvalidRemainingAccounts
        );
        require!(
            min_amounts_out.is_empty() || min_amounts_out.len() == slot_count,
            VaultError::InvalidMinAmounts
        );

        let total_shares = vault.total_shares;
        let mut amounts_out: Vec<u64> = Vec::with_capacity(slot_count);
        for slot in vault.assets.iter() {
            let amount = math::redeem_amount(slot.balance, shares, total_shares)
                .ok_or(VaultError::MathOverflow)?;
            amounts_out.push(amount);
        }
        require!(
            amounts_out.iter().any(|amount| *amount > 0),
            VaultError::NothingToRedeem
        );
        for (amount, minimum) in amounts_out.iter().zip(min_amounts_out.iter()) {
            require!(amount >= minimum, VaultError::SlippageExceeded);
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
        for (index, accounts) in ctx.remaining_accounts.chunks_exact(3).enumerate() {
            let slot = &vault.assets[index];
            let mint_info = &accounts[0];
            let reserve_info = &accounts[1];
            let recipient_info = &accounts[2];

            require_keys_eq!(mint_info.key(), slot.mint, VaultError::SlotAccountMismatch);
            require_keys_eq!(
                reserve_info.key(),
                slot.reserve,
                VaultError::SlotAccountMismatch
            );

            let amount = amounts_out[index];
            if amount == 0 {
                continue;
            }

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
                        from: reserve_info.clone(),
                        mint: mint_info.clone(),
                        to: recipient_info.clone(),
                        authority: vault.to_account_info(),
                    },
                    &[signer_seeds],
                ),
                amount,
                slot.decimals,
            )?;
        }

        emit!(Redeemed {
            vault: vault.key(),
            user: ctx.accounts.user.key(),
            shares_in: shares,
            total_shares: vault.total_shares,
            amounts_out,
        });
        Ok(())
    }

    /// 시연용 모의 토큰 faucet을 연다. 관리자만 부른다.
    ///
    /// - `amount_per_claim`: 지갑 하나가 한 번 받는 수량(자산 최소 단위). 0은 거절한다.
    ///
    /// 금고에 등록된 자산이고 그 mint의 발행 권한이 이 faucet PDA일 때만 연다. 실제 자산은
    /// 발행 권한이 발행자에게 있으므로 열리지 않는다. devnet 시연에서 심사위원이 배포 키 없이
    /// 모의 토큰을 받게 하려고 둔 명령이고, 장부 수량과 NAV와 지분은 건드리지 않는다.
    /// faucet은 자산마다 한 번만 열고, 수량은 바꿀 수 없다.
    pub fn open_faucet(ctx: Context<OpenFaucet>, amount_per_claim: u64) -> Result<()> {
        require!(amount_per_claim > 0, VaultError::ZeroAmount);

        let vault_key = ctx.accounts.vault.key();
        let mint_key = ctx.accounts.asset_mint.key();
        ctx.accounts.vault.slot_index(&mint_key)?;
        let authority: Option<Pubkey> = ctx.accounts.asset_mint.mint_authority.into();
        require!(
            authority == Some(ctx.accounts.faucet.key()),
            VaultError::FaucetNotMintAuthority
        );

        let faucet = &mut ctx.accounts.faucet;
        faucet.vault = vault_key;
        faucet.mint = mint_key;
        faucet.amount_per_claim = amount_per_claim;
        faucet.bump = ctx.bumps.faucet;
        Ok(())
    }

    /// faucet에서 모의 토큰을 받는다. 누구나 부르고, 지갑 하나가 faucet 하나에서 한 번만 받는다.
    ///
    /// 수령 기록 PDA를 만들어 두 번째 호출을 막는다. 이미 있으면 계정 생성이 실패한다.
    /// 받는 토큰 계정은 호출자 소유여야 한다. 기록 계정의 임대료와 수수료는 호출자가 낸다.
    /// 지갑을 새로 만들면 다시 받을 수 있다. 값이 없는 모의 토큰이라 그것까지 막지는 않는다.
    pub fn claim_faucet(ctx: Context<ClaimFaucet>) -> Result<()> {
        ctx.accounts.claim.claimed_at = Clock::get()?.unix_timestamp;

        let faucet = &ctx.accounts.faucet;
        let signer_seeds: &[&[u8]] = &[
            FAUCET_SEED,
            faucet.vault.as_ref(),
            faucet.mint.as_ref(),
            &[faucet.bump],
        ];
        token_interface::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                MintTo {
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.user_token.to_account_info(),
                    authority: faucet.to_account_info(),
                },
                &[signer_seeds],
            ),
            faucet.amount_per_claim,
        )?;
        Ok(())
    }

    /// NAV를 계산해 돌려준다. 상태를 바꾸지 않으므로 시뮬레이션으로 부르면 된다.
    ///
    /// 장부 수량 × 저장된 가격의 합이고 내림한다. 가격이 유효 시간을 넘겼어도 계산은
    /// 하고 `stale`로 알린다.
    pub fn nav(ctx: Context<ViewNav>) -> Result<NavView> {
        let vault = &ctx.accounts.vault;
        let now = Clock::get()?.unix_timestamp;
        let nav_usd = vault.nav(Rounding::Down)?;
        let share_price_usd =
            math::share_price(nav_usd, vault.total_shares).ok_or(VaultError::MathOverflow)?;

        Ok(NavView {
            nav_usd,
            total_shares: vault.total_shares,
            share_price_usd,
            stale: !vault.prices_fresh(now),
            timestamp: now,
        })
    }
}

/// `register_asset` 입력.
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct RegisterAssetParams {
    /// 토큰 1개의 USD 값 × 10^8.
    pub price: u64,
    /// 예치 한도(자산 최소 단위).
    pub deposit_cap: u64,
    /// 비중 한도(bps), 1~10_000.
    pub max_weight_bps: u16,
    /// Pyth 피드 ID 자리. 없으면 0으로 채운다.
    pub pyth_feed_id: [u8; 32],
    /// 실물자산 슬롯 표시.
    pub is_rwa: bool,
}

/// `nav` 반환값.
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct NavView {
    /// NAV(USD × 10^6), 내림.
    pub nav_usd: u64,
    /// 지분 총량(10^6 단위). 잠긴 `DEAD_SHARES`를 포함한다.
    pub total_shares: u64,
    /// STAPLE 1개의 USD 값 × 10^6, 내림. 지분이 없으면 1_000_000.
    pub share_price_usd: u64,
    /// NAV에 들어간 가격 중 유효 시간을 넘긴 것이 있으면 `true`.
    pub stale: bool,
    /// 계산에 쓴 체인 시각(Unix 초).
    pub timestamp: i64,
}

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + Vault::INIT_SPACE,
        seeds = [VAULT_SEED, admin.key().as_ref()],
        bump
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(
        init,
        payer = admin,
        seeds = [SHARE_MINT_SEED, vault.key().as_ref()],
        bump,
        mint::decimals = SHARE_DECIMALS,
        mint::authority = vault,
        mint::token_program = token_program
    )]
    pub share_mint: Box<InterfaceAccount<'info, Mint>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RegisterAsset<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.admin.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mint::token_program = token_program)]
    pub asset_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = admin,
        seeds = [RESERVE_SEED, vault.key().as_ref(), asset_mint.key().as_ref()],
        bump,
        token::mint = asset_mint,
        token::authority = vault,
        token::token_program = token_program
    )]
    pub reserve: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.admin.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized
    )]
    pub vault: Box<Account<'info, Vault>>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.admin.as_ref()],
        bump = vault.bump,
        has_one = share_mint
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mint::token_program = asset_token_program)]
    pub asset_mint: Box<InterfaceAccount<'info, Mint>>,
    /// 슬롯에 저장된 보관 계정과 같은지는 명령 본문에서 확인한다.
    #[account(mut, token::mint = asset_mint, token::token_program = asset_token_program)]
    pub reserve: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = asset_mint, token::token_program = asset_token_program)]
    pub user_asset: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut)]
    pub share_mint: Box<InterfaceAccount<'info, Mint>>,
    /// 지분을 받을 계정. 소유자는 검사하지 않는다. 예치자가 받을 곳을 고른다.
    #[account(mut, token::mint = share_mint)]
    pub user_share: Box<InterfaceAccount<'info, TokenAccount>>,
    pub asset_token_program: Interface<'info, TokenInterface>,
    pub share_token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Redeem<'info> {
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.admin.as_ref()],
        bump = vault.bump,
        has_one = share_mint
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut)]
    pub share_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = share_mint)]
    pub user_share: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub token_2022_program: Program<'info, Token2022>,
}

#[derive(Accounts)]
pub struct ViewNav<'info> {
    #[account(seeds = [VAULT_SEED, vault.admin.as_ref()], bump = vault.bump)]
    pub vault: Box<Account<'info, Vault>>,
}

#[derive(Accounts)]
pub struct OpenFaucet<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        seeds = [VAULT_SEED, vault.admin.as_ref()],
        bump = vault.bump,
        has_one = admin @ VaultError::Unauthorized
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mint::token_program = token_program)]
    pub asset_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = admin,
        space = 8 + Faucet::INIT_SPACE,
        seeds = [FAUCET_SEED, vault.key().as_ref(), asset_mint.key().as_ref()],
        bump
    )]
    pub faucet: Box<Account<'info, Faucet>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClaimFaucet<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(
        seeds = [FAUCET_SEED, faucet.vault.as_ref(), faucet.mint.as_ref()],
        bump = faucet.bump,
        has_one = mint
    )]
    pub faucet: Box<Account<'info, Faucet>>,
    #[account(mut, mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = user,
        space = 8 + FaucetClaim::INIT_SPACE,
        seeds = [FAUCET_CLAIM_SEED, faucet.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub claim: Box<Account<'info, FaucetClaim>>,
    #[account(
        mut,
        token::mint = mint,
        token::authority = user,
        token::token_program = token_program
    )]
    pub user_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

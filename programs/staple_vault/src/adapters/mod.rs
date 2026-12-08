//! 랜딩처 어댑터 경계.
//!
//! 금고 회계(`venues.rs`, `redeem.rs`)는 랜딩처를 아래 다섯 가지로만 다룬다. 랜딩처 종류마다
//! 이 다섯 가지를 구현한 모듈이 하나씩 있다.
//!
//! 1. `snapshot`: 상태 계정에서 자산 mint, 총 유동성, 영수증 총량, 가용 유동성을 읽는다.
//! 2. `receipt_units`: 금고 쪽 영수증 계정이 가진 몫을 읽는다.
//! 3. `deposit` / `withdraw`: 중간 계정과 랜딩처 사이로 자산을 옮기는 CPI.
//! 4. `transfer_in_kind`: 영수증을 상환자에게 넘긴다. 옮길 수 있는 영수증일 때만 된다.
//! 5. `check_untouched`: CPI 뒤 금고 쪽 계정의 소유자와 위임이 그대로인지 확인한다.
//!
//! 실제 프로토콜을 붙일 때는 `VenueKind`에 종류를 더하고 그 프로그램의 계정 배치와
//! 명령으로 같은 다섯 가지를 쓴다. Kamino(klend)와 Save는 `ctoken`과 같은 모양이다
//! (`refresh_reserve` 뒤 `deposit_reserve_liquidity`, `redeem_reserve_collateral`,
//! 교환비는 준비금의 총 유동성 ÷ cToken 발행량). marginfi는 `shares`와 같은 모양이다
//! (`lending_account_deposit`, `lending_account_withdraw`, 몫 값은 bank의 `asset_share_value`).
//!
//! 신뢰 가정: 랜딩처 프로그램은 그 처에 맡긴 자금에 대해 믿는다. CPI에는 금고 PDA가 아니라
//! 그 처 전용 권한 PDA만 서명하므로, 랜딩처가 건드릴 수 있는 것은 그 PDA가 가진 중간 계정과
//! 영수증 계정뿐이다. 호출부는 CPI 뒤 잔액 변화와 `check_untouched`로 결과를 확인한다.

use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenAccount;

use crate::error::VaultError;
use crate::state::VenueKind;

pub mod ctoken;
pub mod shares;

/// 랜딩처 상태 계정에서 읽은 값. 모두 랜딩처의 장부 값이다(토큰 계정 잔액이 아니다).
pub struct Snapshot {
    /// 랜딩처가 받는 자산 mint.
    pub liquidity_mint: Pubkey,
    /// 영수증 mint(옮길 수 있는 영수증일 때). 몫형은 `None`.
    pub receipt_mint: Option<Pubkey>,
    /// 총 유동성(가용 + 대출, 자산 최소 단위).
    pub total_underlying: u64,
    /// 영수증(몫) 총량.
    pub total_units: u64,
    /// 지금 출금할 수 있는 유동성(자산 최소 단위).
    pub available: u64,
}

/// 랜딩처 CPI에 넘기는 계정 묶음. 호출부가 등록된 포지션과 대조한 뒤 만든다.
pub struct VenueAccounts<'a, 'info> {
    /// 랜딩처 프로그램.
    pub program: &'a AccountInfo<'info>,
    /// 상태 계정(준비금, 은행).
    pub state: &'a AccountInfo<'info>,
    /// 랜딩처 유동성 계정.
    pub liquidity: &'a AccountInfo<'info>,
    /// 영수증 mint. 몫형은 쓰지 않는다.
    pub receipt_mint: &'a AccountInfo<'info>,
    /// 금고 쪽 영수증 계정(영수증 토큰 계정, 대출 계정).
    pub receipt: &'a AccountInfo<'info>,
    /// 금고 쪽 중간 토큰 계정.
    pub staging: &'a AccountInfo<'info>,
    /// 랜딩처 권한 PDA. CPI에 서명한다.
    pub authority: &'a AccountInfo<'info>,
    /// 자산 mint.
    pub asset_mint: &'a AccountInfo<'info>,
    /// 자산 mint를 가진 토큰 프로그램(SPL Token 또는 Token-2022).
    pub asset_token_program: &'a AccountInfo<'info>,
    /// 영수증 토큰용 SPL Token 프로그램.
    pub token_program: &'a AccountInfo<'info>,
}

/// 종류별 랜딩처 프로그램 ID. 어댑터는 이 프로그램의 계정 배치만 읽는다.
pub fn program_id(kind: VenueKind) -> Pubkey {
    match kind {
        VenueKind::MockCToken => mock_ctoken_lending::ID,
        VenueKind::MockShares => mock_share_lending::ID,
    }
}

/// 상태 계정을 읽는다. 소유 프로그램이 그 종류의 프로그램이 아니면 거절한다.
pub fn snapshot(kind: VenueKind, state: &AccountInfo) -> Result<Snapshot> {
    require_keys_eq!(
        *state.owner,
        program_id(kind),
        VaultError::VenueAccountMismatch
    );
    match kind {
        VenueKind::MockCToken => ctoken::snapshot(state),
        VenueKind::MockShares => shares::snapshot(state),
    }
}

/// 금고 쪽 영수증 계정의 몫.
pub fn receipt_units(kind: VenueKind, accounts: &VenueAccounts) -> Result<u64> {
    match kind {
        VenueKind::MockCToken => ctoken::receipt_units(accounts),
        VenueKind::MockShares => shares::receipt_units(accounts),
    }
}

/// 중간 계정의 자산 `amount`를 랜딩처에 넣는다.
pub fn deposit(
    kind: VenueKind,
    accounts: &VenueAccounts,
    amount: u64,
    signer: &[&[&[u8]]],
) -> Result<()> {
    match kind {
        VenueKind::MockCToken => ctoken::deposit(accounts, amount, signer),
        VenueKind::MockShares => shares::deposit(accounts, amount, signer),
    }
}

/// 영수증 `units`를 돌려주고 자산을 중간 계정으로 받는다.
pub fn withdraw(
    kind: VenueKind,
    accounts: &VenueAccounts,
    units: u64,
    signer: &[&[&[u8]]],
) -> Result<()> {
    match kind {
        VenueKind::MockCToken => ctoken::withdraw(accounts, units, signer),
        VenueKind::MockShares => shares::withdraw(accounts, units, signer),
    }
}

/// 영수증을 다른 계정으로 옮길 수 있는지.
pub fn supports_in_kind(kind: VenueKind) -> bool {
    match kind {
        VenueKind::MockCToken => true,
        VenueKind::MockShares => false,
    }
}

/// 영수증 `units`를 `to`로 넘긴다. `supports_in_kind`가 `false`면 부르지 않는다.
pub fn transfer_in_kind<'info>(
    kind: VenueKind,
    accounts: &VenueAccounts<'_, 'info>,
    to: &AccountInfo<'info>,
    units: u64,
    signer: &[&[&[u8]]],
) -> Result<()> {
    match kind {
        VenueKind::MockCToken => ctoken::transfer_in_kind(accounts, to, units, signer),
        VenueKind::MockShares => err!(VaultError::VenueKindMismatch),
    }
}

/// CPI 뒤 금고 쪽 계정(중간 계정, 영수증)의 주인이 그대로 권한 PDA이고 위임이 없는지.
pub fn check_untouched(kind: VenueKind, accounts: &VenueAccounts) -> Result<()> {
    check_token_account_untouched(accounts.staging, accounts.authority.key)?;
    match kind {
        VenueKind::MockCToken => {
            check_token_account_untouched(accounts.receipt, accounts.authority.key)
        }
        VenueKind::MockShares => shares::check_untouched(accounts),
    }
}

/// 토큰 계정의 주인이 `authority`이고 위임과 닫기 권한이 없는지.
pub fn check_token_account_untouched(info: &AccountInfo, authority: &Pubkey) -> Result<()> {
    let account = read_token_account(info)?;
    require_keys_eq!(account.owner, *authority, VaultError::VenueTamperedAccount);
    require!(
        Option::<Pubkey>::from(account.delegate).is_none()
            && Option::<Pubkey>::from(account.close_authority).is_none(),
        VaultError::VenueTamperedAccount
    );
    Ok(())
}

/// SPL Token·Token-2022 토큰 계정을 읽는다.
pub fn read_token_account(info: &AccountInfo) -> Result<TokenAccount> {
    let data = info.try_borrow_data()?;
    TokenAccount::try_deserialize(&mut &data[..])
}

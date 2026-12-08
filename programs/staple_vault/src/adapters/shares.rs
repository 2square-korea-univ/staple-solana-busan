//! 몫 계정형 랜딩처 어댑터(marginfi 모양). 로컬 모의 프로그램 `mock_share_lending`을 부른다.
//!
//! 몫은 랜딩처 프로그램 안의 대출 계정(PDA `["account", bank, 랜딩처 권한 PDA]`)에 적힌다.
//! 다른 지갑으로 옮길 수 없으므로 in-kind 상환을 지원하지 않는다.

use anchor_lang::prelude::*;
use mock_share_lending::cpi::accounts::Move;
use mock_share_lending::{Bank, LendingAccount};

use super::{Snapshot, VenueAccounts};
use crate::error::VaultError;

pub fn snapshot(state: &AccountInfo) -> Result<Snapshot> {
    let data = state.try_borrow_data()?;
    let bank = Bank::try_deserialize(&mut &data[..])?;
    Ok(Snapshot {
        liquidity_mint: bank.mint,
        receipt_mint: None,
        total_underlying: bank.total_assets()?,
        total_units: bank.total_shares,
        available: bank.available,
    })
}

fn read_account(accounts: &VenueAccounts) -> Result<LendingAccount> {
    require_keys_eq!(
        *accounts.receipt.owner,
        mock_share_lending::ID,
        VaultError::VenueAccountMismatch
    );
    let data = accounts.receipt.try_borrow_data()?;
    LendingAccount::try_deserialize(&mut &data[..])
}

pub fn receipt_units(accounts: &VenueAccounts) -> Result<u64> {
    Ok(read_account(accounts)?.shares)
}

/// 대출 계정의 주인이 그대로 랜딩처 권한 PDA이고 은행이 그대로인지.
pub fn check_untouched(accounts: &VenueAccounts) -> Result<()> {
    let account = read_account(accounts)?;
    require_keys_eq!(
        account.owner,
        accounts.authority.key(),
        VaultError::VenueTamperedAccount
    );
    require_keys_eq!(
        account.bank,
        accounts.state.key(),
        VaultError::VenueTamperedAccount
    );
    Ok(())
}

fn move_accounts<'info>(accounts: &VenueAccounts<'_, 'info>) -> Move<'info> {
    Move {
        owner: accounts.authority.clone(),
        bank: accounts.state.clone(),
        lending_account: accounts.receipt.clone(),
        mint: accounts.asset_mint.clone(),
        liquidity_vault: accounts.liquidity.clone(),
        user_token: accounts.staging.clone(),
        token_program: accounts.asset_token_program.clone(),
    }
}

pub fn deposit(accounts: &VenueAccounts, amount: u64, signer: &[&[&[u8]]]) -> Result<()> {
    mock_share_lending::cpi::deposit(
        CpiContext::new_with_signer(accounts.program.key(), move_accounts(accounts), signer),
        amount,
    )
}

pub fn withdraw(accounts: &VenueAccounts, units: u64, signer: &[&[&[u8]]]) -> Result<()> {
    mock_share_lending::cpi::withdraw(
        CpiContext::new_with_signer(accounts.program.key(), move_accounts(accounts), signer),
        units,
    )
}

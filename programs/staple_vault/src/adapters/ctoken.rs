//! cToken형 랜딩처 어댑터(Kamino·Save 모양). 로컬 모의 프로그램 `mock_ctoken_lending`을 부른다.
//!
//! 몫은 금고 쪽 영수증 토큰 계정(PDA `["receipt", vault, reserve]`)의 cToken 잔액이다.
//! cToken은 SPL Token이라 상환자에게 그대로 넘길 수 있다(in-kind).

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TransferChecked};
use mock_ctoken_lending::cpi::accounts::Move;
use mock_ctoken_lending::Reserve;

use super::{read_token_account, Snapshot, VenueAccounts};
use crate::error::VaultError;

pub fn snapshot(state: &AccountInfo) -> Result<Snapshot> {
    let data = state.try_borrow_data()?;
    let reserve = Reserve::try_deserialize(&mut &data[..])?;
    Ok(Snapshot {
        liquidity_mint: reserve.liquidity_mint,
        receipt_mint: Some(reserve.collateral_mint),
        total_underlying: reserve.total_liquidity()?,
        total_units: reserve.collateral_supply,
        available: reserve.available,
    })
}

pub fn receipt_units(accounts: &VenueAccounts) -> Result<u64> {
    Ok(read_token_account(accounts.receipt)?.amount)
}

fn move_accounts<'info>(accounts: &VenueAccounts<'_, 'info>) -> Move<'info> {
    Move {
        owner: accounts.authority.clone(),
        reserve: accounts.state.clone(),
        liquidity_mint: accounts.asset_mint.clone(),
        liquidity_supply: accounts.liquidity.clone(),
        collateral_mint: accounts.receipt_mint.clone(),
        user_liquidity: accounts.staging.clone(),
        user_collateral: accounts.receipt.clone(),
        liquidity_token_program: accounts.asset_token_program.clone(),
        collateral_token_program: accounts.token_program.clone(),
    }
}

pub fn deposit(accounts: &VenueAccounts, amount: u64, signer: &[&[&[u8]]]) -> Result<()> {
    mock_ctoken_lending::cpi::deposit(
        CpiContext::new_with_signer(accounts.program.key(), move_accounts(accounts), signer),
        amount,
    )
}

pub fn withdraw(accounts: &VenueAccounts, units: u64, signer: &[&[&[u8]]]) -> Result<()> {
    mock_ctoken_lending::cpi::withdraw(
        CpiContext::new_with_signer(accounts.program.key(), move_accounts(accounts), signer),
        units,
    )
}

pub fn transfer_in_kind<'info>(
    accounts: &VenueAccounts<'_, 'info>,
    to: &AccountInfo<'info>,
    units: u64,
    signer: &[&[&[u8]]],
) -> Result<()> {
    let decimals = {
        let data = accounts.receipt_mint.try_borrow_data()?;
        Mint::try_deserialize(&mut &data[..])?.decimals
    };
    require_keys_eq!(
        *accounts.receipt_mint.owner,
        accounts.token_program.key(),
        VaultError::VenueAccountMismatch
    );
    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            accounts.token_program.key(),
            TransferChecked {
                from: accounts.receipt.clone(),
                mint: accounts.receipt_mint.clone(),
                to: to.clone(),
                authority: accounts.authority.clone(),
            },
            signer,
        ),
        units,
        decimals,
    )
}

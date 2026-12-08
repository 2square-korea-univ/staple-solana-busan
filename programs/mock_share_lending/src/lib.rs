//! 모의 몫(share) 계정형 랜딩 프로그램. 로컬 테스트 전용이다. 실제 자금에 쓰지 않는다.
//!
//! marginfi처럼 예치하면 영수증 토큰 없이 이 프로그램 안의 대출 계정(`LendingAccount`)에
//! 몫만 적힌다. 몫은 다른 지갑으로 옮길 수 없다. 금고의 `adapters::shares` 어댑터가 부른다.
//!
//! 회계
//! - 총 자산 L = `available` + `borrowed`. 몫 1개의 값 = L ÷ `total_shares`.
//!   유동성 금고 계정의 실제 잔액은 읽지 않는다.
//! - 예치: 몫 = 예치량 × 총 몫 ÷ L, 내림. 첫 예치는 1:1.
//! - 출금: 받을 양 = 몫 × L ÷ 총 몫, 내림. `available`보다 많으면 거절한다.
//!
//! 운영자는 대출자 역할을 흉내 내는 테스트 장치다(빌리기, 이자, 갚기, 손실 처리).

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

declare_id!("31ap7R4gxLsQqYZXDexVbMv9nXy1Qmk9EjVscXNkJToN");

#[constant]
pub const BANK_SEED: &[u8] = b"bank";
#[constant]
pub const VAULT_SEED: &[u8] = b"liquidity";
#[constant]
pub const ACCOUNT_SEED: &[u8] = b"account";

#[program]
pub mod mock_share_lending {
    use super::*;

    /// 자산 하나의 은행(bank)을 연다. PDA `["bank", operator, mint]`.
    pub fn init_bank(ctx: Context<InitBank>) -> Result<()> {
        let bank = &mut ctx.accounts.bank;
        bank.operator = ctx.accounts.operator.key();
        bank.mint = ctx.accounts.mint.key();
        bank.liquidity_vault = ctx.accounts.liquidity_vault.key();
        bank.available = 0;
        bank.borrowed = 0;
        bank.total_shares = 0;
        bank.bump = ctx.bumps.bank;
        Ok(())
    }

    /// 대출 계정을 만든다. PDA `["account", bank, owner]`. 주인이 서명해야 한다.
    pub fn init_account(ctx: Context<InitAccount>) -> Result<()> {
        let account = &mut ctx.accounts.lending_account;
        account.bank = ctx.accounts.bank.key();
        account.owner = ctx.accounts.owner.key();
        account.shares = 0;
        account.bump = ctx.bumps.lending_account;
        Ok(())
    }

    /// 예치한다. 유동성 금고에 실제로 들어온 양만큼 몫을 적는다.
    pub fn deposit(ctx: Context<Move>, amount: u64) -> Result<()> {
        require!(amount > 0, LendingError::ZeroAmount);
        let before = ctx.accounts.liquidity_vault.amount;
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.user_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.liquidity_vault.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;
        ctx.accounts.liquidity_vault.reload()?;
        let received = ctx
            .accounts
            .liquidity_vault
            .amount
            .checked_sub(before)
            .ok_or(LendingError::MathOverflow)?;

        let bank = &ctx.accounts.bank;
        let shares = if bank.total_shares == 0 {
            received
        } else {
            mul_div(received, bank.total_shares, bank.total_assets()?)?
        };
        require!(shares > 0, LendingError::ZeroAmount);

        let bank = &mut ctx.accounts.bank;
        bank.available = bank
            .available
            .checked_add(received)
            .ok_or(LendingError::MathOverflow)?;
        bank.total_shares = bank
            .total_shares
            .checked_add(shares)
            .ok_or(LendingError::MathOverflow)?;
        let account = &mut ctx.accounts.lending_account;
        account.shares = account
            .shares
            .checked_add(shares)
            .ok_or(LendingError::MathOverflow)?;
        Ok(())
    }

    /// 몫을 줄이고 유동성을 받는다. 가용 유동성이 모자라면 거절한다.
    pub fn withdraw(ctx: Context<Move>, shares: u64) -> Result<()> {
        require!(shares > 0, LendingError::ZeroAmount);
        require!(
            shares <= ctx.accounts.lending_account.shares,
            LendingError::InsufficientShares
        );
        let bank = &ctx.accounts.bank;
        let amount = mul_div(shares, bank.total_assets()?, bank.total_shares)?;
        require!(amount > 0, LendingError::ZeroAmount);
        require!(
            amount <= bank.available,
            LendingError::InsufficientLiquidity
        );

        let seeds: &[&[u8]] = &[
            BANK_SEED,
            bank.operator.as_ref(),
            bank.mint.as_ref(),
            &[bank.bump],
        ];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.liquidity_vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.user_token.to_account_info(),
                    authority: ctx.accounts.bank.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;

        let bank = &mut ctx.accounts.bank;
        bank.available -= amount;
        bank.total_shares -= shares;
        ctx.accounts.lending_account.shares -= shares;
        Ok(())
    }

    /// 운영자가 유동성을 빌려 간다. 가용량을 모두 빌리면 사용률 100%다.
    pub fn borrow(ctx: Context<OperatorMove>, amount: u64) -> Result<()> {
        let bank = &ctx.accounts.bank;
        require!(
            amount <= bank.available,
            LendingError::InsufficientLiquidity
        );
        let seeds: &[&[u8]] = &[
            BANK_SEED,
            bank.operator.as_ref(),
            bank.mint.as_ref(),
            &[bank.bump],
        ];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.liquidity_vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.operator_token.to_account_info(),
                    authority: ctx.accounts.bank.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;
        let bank = &mut ctx.accounts.bank;
        bank.available -= amount;
        bank.borrowed = bank
            .borrowed
            .checked_add(amount)
            .ok_or(LendingError::MathOverflow)?;
        Ok(())
    }

    /// 운영자가 빌린 것을 갚는다.
    pub fn repay(ctx: Context<OperatorMove>, amount: u64) -> Result<()> {
        require!(
            amount <= ctx.accounts.bank.borrowed,
            LendingError::MathOverflow
        );
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.operator_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.liquidity_vault.to_account_info(),
                    authority: ctx.accounts.operator.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;
        let bank = &mut ctx.accounts.bank;
        bank.available = bank
            .available
            .checked_add(amount)
            .ok_or(LendingError::MathOverflow)?;
        bank.borrowed -= amount;
        Ok(())
    }

    /// 대출 이자가 쌓인다. 몫 1개의 값이 오른다.
    pub fn accrue_interest(ctx: Context<Operate>, amount: u64) -> Result<()> {
        let bank = &mut ctx.accounts.bank;
        bank.borrowed = bank
            .borrowed
            .checked_add(amount)
            .ok_or(LendingError::MathOverflow)?;
        Ok(())
    }

    /// 갚지 못한 대출을 손실 처리한다. 몫 1개의 값이 내린다.
    pub fn write_off(ctx: Context<Operate>, amount: u64) -> Result<()> {
        let bank = &mut ctx.accounts.bank;
        require!(amount <= bank.borrowed, LendingError::MathOverflow);
        bank.borrowed -= amount;
        Ok(())
    }
}

fn mul_div(a: u64, b: u64, c: u64) -> Result<u64> {
    require!(c > 0, LendingError::MathOverflow);
    let value = (a as u128) * (b as u128) / (c as u128);
    u64::try_from(value).map_err(|_| error!(LendingError::MathOverflow))
}

/// 자산 하나의 은행. PDA `["bank", operator, mint]`.
#[account]
#[derive(InitSpace)]
pub struct Bank {
    pub operator: Pubkey,
    pub mint: Pubkey,
    /// 은행 PDA가 가진 유동성 금고 계정. PDA `["liquidity", bank]`.
    pub liquidity_vault: Pubkey,
    /// 지금 출금할 수 있는 유동성(장부 값).
    pub available: u64,
    /// 빌려 간 유동성과 쌓인 이자(장부 값).
    pub borrowed: u64,
    /// 모든 대출 계정의 몫 합.
    pub total_shares: u64,
    pub bump: u8,
}

impl Bank {
    /// 총 자산 L = available + borrowed.
    pub fn total_assets(&self) -> Result<u64> {
        self.available
            .checked_add(self.borrowed)
            .ok_or_else(|| error!(LendingError::MathOverflow))
    }
}

/// 대출 계정. PDA `["account", bank, owner]`. 몫은 옮길 수 없다.
#[account]
#[derive(InitSpace)]
pub struct LendingAccount {
    pub bank: Pubkey,
    pub owner: Pubkey,
    pub shares: u64,
    pub bump: u8,
}

#[error_code]
pub enum LendingError {
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Not enough available liquidity in the bank")]
    InsufficientLiquidity,
    #[msg("Account does not hold that many shares")]
    InsufficientShares,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}

#[derive(Accounts)]
pub struct InitBank<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = operator,
        space = 8 + Bank::INIT_SPACE,
        seeds = [BANK_SEED, operator.key().as_ref(), mint.key().as_ref()],
        bump
    )]
    pub bank: Box<Account<'info, Bank>>,
    #[account(
        init,
        payer = operator,
        seeds = [VAULT_SEED, bank.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = bank,
        token::token_program = token_program
    )]
    pub liquidity_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitAccount<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub owner: Signer<'info>,
    pub bank: Box<Account<'info, Bank>>,
    #[account(
        init,
        payer = payer,
        space = 8 + LendingAccount::INIT_SPACE,
        seeds = [ACCOUNT_SEED, bank.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub lending_account: Box<Account<'info, LendingAccount>>,
    pub system_program: Program<'info, System>,
}

/// 예치와 출금. 금고 어댑터는 이 순서대로 계정을 넘긴다.
#[derive(Accounts)]
pub struct Move<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = mint, has_one = liquidity_vault)]
    pub bank: Box<Account<'info, Bank>>,
    #[account(mut, has_one = bank, has_one = owner)]
    pub lending_account: Box<Account<'info, LendingAccount>>,
    #[account(mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub liquidity_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = mint, token::token_program = token_program)]
    pub user_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct OperatorMove<'info> {
    pub operator: Signer<'info>,
    #[account(mut, has_one = operator, has_one = mint, has_one = liquidity_vault)]
    pub bank: Box<Account<'info, Bank>>,
    #[account(mint::token_program = token_program)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub liquidity_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = mint, token::token_program = token_program)]
    pub operator_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct Operate<'info> {
    pub operator: Signer<'info>,
    #[account(mut, has_one = operator)]
    pub bank: Box<Account<'info, Bank>>,
}

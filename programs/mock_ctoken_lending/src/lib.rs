//! 모의 cToken형 랜딩 프로그램. 로컬 테스트 전용이다. 실제 자금에 쓰지 않는다.
//!
//! Kamino(klend)·Save(Solend)처럼 예치하면 옮길 수 있는 영수증 토큰(collateral, cToken)을
//! 받는다. 금고의 `adapters::ctoken` 어댑터가 이 프로그램을 부른다.
//!
//! 회계
//! - 총 유동성 L = `available`(금고에 남은 양) + `borrowed`(빌려 간 양과 쌓인 이자).
//! - 교환비 = L ÷ `collateral_supply`. 유동성 공급 계정의 실제 잔액은 읽지 않는다. 그래서
//!   공급 계정으로 직접 보낸 토큰은 교환비를 바꾸지 못한다(실제 klend·Solend도 장부 값을 쓴다).
//! - 예치: 받을 영수증 = 예치량 × 영수증 총량 ÷ L, 내림. 첫 예치는 1:1.
//! - 출금: 받을 유동성 = 영수증 × L ÷ 영수증 총량, 내림. `available`보다 많으면 거절한다
//!   (사용률 100%이면 출금이 막힌다).
//!
//! 운영자(`operator`)는 대출자 역할을 흉내 낸다. 빌리기, 이자 쌓기, 갚기, 손실 처리로
//! 사용률과 교환비를 바꾼다. 실제 프로토콜에는 이런 권한이 없다. 테스트 장치다.

use anchor_lang::prelude::*;
use anchor_spl::token::Token;
use anchor_spl::token_interface::{
    self, Burn, Mint, MintTo, TokenAccount, TokenInterface, TransferChecked,
};

declare_id!("3kyUMkYHRYChgSdYvCZ33HDTrBnUt8pgoHpFXjwRBwNn");

#[constant]
pub const RESERVE_SEED: &[u8] = b"reserve";
#[constant]
pub const LIQUIDITY_SEED: &[u8] = b"liquidity";
#[constant]
pub const COLLATERAL_SEED: &[u8] = b"collateral";

#[program]
pub mod mock_ctoken_lending {
    use super::*;

    /// 자산 하나의 준비금(reserve)을 연다. 서명자가 운영자다.
    /// 준비금 주소는 `["reserve", operator, liquidity_mint]`라 운영자마다 시장이 따로 생긴다.
    pub fn init_reserve(ctx: Context<InitReserve>) -> Result<()> {
        let reserve = &mut ctx.accounts.reserve;
        reserve.operator = ctx.accounts.operator.key();
        reserve.liquidity_mint = ctx.accounts.liquidity_mint.key();
        reserve.liquidity_supply = ctx.accounts.liquidity_supply.key();
        reserve.collateral_mint = ctx.accounts.collateral_mint.key();
        reserve.available = 0;
        reserve.borrowed = 0;
        reserve.collateral_supply = 0;
        reserve.bump = ctx.bumps.reserve;
        Ok(())
    }

    /// 유동성을 넣고 영수증 토큰을 받는다. 공급 계정에 실제로 들어온 양만 인정한다.
    pub fn deposit(ctx: Context<Move>, amount: u64) -> Result<()> {
        require!(amount > 0, LendingError::ZeroAmount);
        let before = ctx.accounts.liquidity_supply.amount;
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.liquidity_token_program.key(),
                TransferChecked {
                    from: ctx.accounts.user_liquidity.to_account_info(),
                    mint: ctx.accounts.liquidity_mint.to_account_info(),
                    to: ctx.accounts.liquidity_supply.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.liquidity_mint.decimals,
        )?;
        ctx.accounts.liquidity_supply.reload()?;
        let received = ctx
            .accounts
            .liquidity_supply
            .amount
            .checked_sub(before)
            .ok_or(LendingError::MathOverflow)?;

        let reserve = &ctx.accounts.reserve;
        let minted = if reserve.collateral_supply == 0 {
            received
        } else {
            mul_div(
                received,
                reserve.collateral_supply,
                reserve.total_liquidity()?,
            )?
        };
        require!(minted > 0, LendingError::ZeroAmount);

        let seeds: &[&[u8]] = &[
            RESERVE_SEED,
            reserve.operator.as_ref(),
            reserve.liquidity_mint.as_ref(),
            &[reserve.bump],
        ];
        token_interface::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.collateral_token_program.key(),
                MintTo {
                    mint: ctx.accounts.collateral_mint.to_account_info(),
                    to: ctx.accounts.user_collateral.to_account_info(),
                    authority: ctx.accounts.reserve.to_account_info(),
                },
                &[seeds],
            ),
            minted,
        )?;

        let reserve = &mut ctx.accounts.reserve;
        reserve.available = reserve
            .available
            .checked_add(received)
            .ok_or(LendingError::MathOverflow)?;
        reserve.collateral_supply = reserve
            .collateral_supply
            .checked_add(minted)
            .ok_or(LendingError::MathOverflow)?;
        Ok(())
    }

    /// 영수증 토큰을 태우고 유동성을 받는다. 가용 유동성이 모자라면 거절한다.
    pub fn withdraw(ctx: Context<Move>, collateral: u64) -> Result<()> {
        require!(collateral > 0, LendingError::ZeroAmount);
        let reserve = &ctx.accounts.reserve;
        let amount = mul_div(
            collateral,
            reserve.total_liquidity()?,
            reserve.collateral_supply,
        )?;
        require!(amount > 0, LendingError::ZeroAmount);
        require!(
            amount <= reserve.available,
            LendingError::InsufficientLiquidity
        );

        token_interface::burn(
            CpiContext::new(
                ctx.accounts.collateral_token_program.key(),
                Burn {
                    mint: ctx.accounts.collateral_mint.to_account_info(),
                    from: ctx.accounts.user_collateral.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            collateral,
        )?;
        let seeds: &[&[u8]] = &[
            RESERVE_SEED,
            reserve.operator.as_ref(),
            reserve.liquidity_mint.as_ref(),
            &[reserve.bump],
        ];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.liquidity_token_program.key(),
                TransferChecked {
                    from: ctx.accounts.liquidity_supply.to_account_info(),
                    mint: ctx.accounts.liquidity_mint.to_account_info(),
                    to: ctx.accounts.user_liquidity.to_account_info(),
                    authority: ctx.accounts.reserve.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            ctx.accounts.liquidity_mint.decimals,
        )?;

        let reserve = &mut ctx.accounts.reserve;
        reserve.available -= amount;
        reserve.collateral_supply -= collateral;
        Ok(())
    }

    /// 운영자가 유동성을 빌려 간다(대출자 흉내). 가용량을 모두 빌리면 사용률 100%다.
    pub fn borrow(ctx: Context<OperatorMove>, amount: u64) -> Result<()> {
        let reserve = &ctx.accounts.reserve;
        require!(
            amount <= reserve.available,
            LendingError::InsufficientLiquidity
        );
        let seeds: &[&[u8]] = &[
            RESERVE_SEED,
            reserve.operator.as_ref(),
            reserve.liquidity_mint.as_ref(),
            &[reserve.bump],
        ];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.liquidity_token_program.key(),
                TransferChecked {
                    from: ctx.accounts.liquidity_supply.to_account_info(),
                    mint: ctx.accounts.liquidity_mint.to_account_info(),
                    to: ctx.accounts.operator_liquidity.to_account_info(),
                    authority: ctx.accounts.reserve.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            ctx.accounts.liquidity_mint.decimals,
        )?;
        let reserve = &mut ctx.accounts.reserve;
        reserve.available -= amount;
        reserve.borrowed = reserve
            .borrowed
            .checked_add(amount)
            .ok_or(LendingError::MathOverflow)?;
        Ok(())
    }

    /// 운영자가 빌린 것을 갚는다. 갚은 만큼 가용량이 늘어 출금이 다시 열린다.
    pub fn repay(ctx: Context<OperatorMove>, amount: u64) -> Result<()> {
        require!(
            amount <= ctx.accounts.reserve.borrowed,
            LendingError::MathOverflow
        );
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.liquidity_token_program.key(),
                TransferChecked {
                    from: ctx.accounts.operator_liquidity.to_account_info(),
                    mint: ctx.accounts.liquidity_mint.to_account_info(),
                    to: ctx.accounts.liquidity_supply.to_account_info(),
                    authority: ctx.accounts.operator.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.liquidity_mint.decimals,
        )?;
        let reserve = &mut ctx.accounts.reserve;
        reserve.available = reserve
            .available
            .checked_add(amount)
            .ok_or(LendingError::MathOverflow)?;
        reserve.borrowed -= amount;
        Ok(())
    }

    /// 대출 이자가 쌓인다. 빌린 양이 늘어 교환비가 오른다.
    pub fn accrue_interest(ctx: Context<Operate>, amount: u64) -> Result<()> {
        let reserve = &mut ctx.accounts.reserve;
        reserve.borrowed = reserve
            .borrowed
            .checked_add(amount)
            .ok_or(LendingError::MathOverflow)?;
        Ok(())
    }

    /// 갚지 못한 대출을 손실 처리한다. 빌린 양이 줄어 교환비가 내린다(해킹·부실 흉내).
    pub fn write_off(ctx: Context<Operate>, amount: u64) -> Result<()> {
        let reserve = &mut ctx.accounts.reserve;
        require!(amount <= reserve.borrowed, LendingError::MathOverflow);
        reserve.borrowed -= amount;
        Ok(())
    }
}

/// `a × b ÷ c`, 내림. c가 0이거나 결과가 u64를 넘으면 오류.
fn mul_div(a: u64, b: u64, c: u64) -> Result<u64> {
    require!(c > 0, LendingError::MathOverflow);
    let value = (a as u128) * (b as u128) / (c as u128);
    u64::try_from(value).map_err(|_| error!(LendingError::MathOverflow))
}

/// 자산 하나의 준비금. PDA `["reserve", operator, liquidity_mint]`.
#[account]
#[derive(InitSpace)]
pub struct Reserve {
    pub operator: Pubkey,
    pub liquidity_mint: Pubkey,
    /// 준비금 PDA가 가진 유동성 공급 계정. PDA `["liquidity", reserve]`.
    pub liquidity_supply: Pubkey,
    /// 영수증 토큰 mint(SPL Token). PDA `["collateral", reserve]`, 발행 권한은 준비금 PDA.
    pub collateral_mint: Pubkey,
    /// 지금 출금할 수 있는 유동성(장부 값).
    pub available: u64,
    /// 빌려 간 유동성과 쌓인 이자(장부 값).
    pub borrowed: u64,
    /// 발행된 영수증 토큰 총량.
    pub collateral_supply: u64,
    pub bump: u8,
}

impl Reserve {
    /// 총 유동성 L = available + borrowed.
    pub fn total_liquidity(&self) -> Result<u64> {
        self.available
            .checked_add(self.borrowed)
            .ok_or_else(|| error!(LendingError::MathOverflow))
    }
}

#[error_code]
pub enum LendingError {
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Not enough available liquidity in the reserve")]
    InsufficientLiquidity,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}

#[derive(Accounts)]
pub struct InitReserve<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(mint::token_program = liquidity_token_program)]
    pub liquidity_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = operator,
        space = 8 + Reserve::INIT_SPACE,
        seeds = [RESERVE_SEED, operator.key().as_ref(), liquidity_mint.key().as_ref()],
        bump
    )]
    pub reserve: Box<Account<'info, Reserve>>,
    #[account(
        init,
        payer = operator,
        seeds = [LIQUIDITY_SEED, reserve.key().as_ref()],
        bump,
        token::mint = liquidity_mint,
        token::authority = reserve,
        token::token_program = liquidity_token_program
    )]
    pub liquidity_supply: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        init,
        payer = operator,
        seeds = [COLLATERAL_SEED, reserve.key().as_ref()],
        bump,
        mint::decimals = liquidity_mint.decimals,
        mint::authority = reserve,
        mint::token_program = collateral_token_program
    )]
    pub collateral_mint: Box<InterfaceAccount<'info, Mint>>,
    pub liquidity_token_program: Interface<'info, TokenInterface>,
    pub collateral_token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// 예치와 출금. 금고 어댑터는 이 순서대로 계정을 넘긴다.
#[derive(Accounts)]
pub struct Move<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        has_one = liquidity_mint,
        has_one = liquidity_supply,
        has_one = collateral_mint
    )]
    pub reserve: Box<Account<'info, Reserve>>,
    #[account(mint::token_program = liquidity_token_program)]
    pub liquidity_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub liquidity_supply: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut)]
    pub collateral_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = liquidity_mint, token::token_program = liquidity_token_program)]
    pub user_liquidity: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = collateral_mint, token::token_program = collateral_token_program)]
    pub user_collateral: Box<InterfaceAccount<'info, TokenAccount>>,
    pub liquidity_token_program: Interface<'info, TokenInterface>,
    pub collateral_token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct OperatorMove<'info> {
    pub operator: Signer<'info>,
    #[account(mut, has_one = operator, has_one = liquidity_mint, has_one = liquidity_supply)]
    pub reserve: Box<Account<'info, Reserve>>,
    #[account(mint::token_program = liquidity_token_program)]
    pub liquidity_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut)]
    pub liquidity_supply: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::mint = liquidity_mint, token::token_program = liquidity_token_program)]
    pub operator_liquidity: Box<InterfaceAccount<'info, TokenAccount>>,
    pub liquidity_token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct Operate<'info> {
    pub operator: Signer<'info>,
    #[account(mut, has_one = operator)]
    pub reserve: Box<Account<'info, Reserve>>,
}

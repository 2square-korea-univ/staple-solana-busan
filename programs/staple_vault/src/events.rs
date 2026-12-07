//! 이벤트. 금액 단위는 `constants.rs`를 따른다(가치 10^6, 가격 10^8, 지분 10^6).

use anchor_lang::prelude::*;

#[event]
pub struct VaultInitialized {
    pub vault: Pubkey,
    pub admin: Pubkey,
    pub share_mint: Pubkey,
    pub max_price_age_secs: u32,
}

#[event]
pub struct AssetRegistered {
    pub vault: Pubkey,
    pub mint: Pubkey,
    pub reserve: Pubkey,
    pub price: u64,
    pub deposit_cap: u64,
    pub max_weight_bps: u16,
    pub is_rwa: bool,
}

#[event]
pub struct PriceUpdated {
    pub vault: Pubkey,
    pub mint: Pubkey,
    pub old_price: u64,
    pub new_price: u64,
    pub updated_at: i64,
}

#[event]
pub struct AssetConfigUpdated {
    pub vault: Pubkey,
    pub mint: Pubkey,
    pub deposit_cap: u64,
    pub max_weight_bps: u16,
    pub deposits_enabled: bool,
}

#[event]
pub struct Deposited {
    pub vault: Pubkey,
    pub user: Pubkey,
    pub mint: Pubkey,
    /// 보관 계정에 실제로 들어온 수량(자산 최소 단위).
    pub amount_in: u64,
    /// 예치 가치(USD × 10^6), 내림.
    pub value_usd: u64,
    /// 예치자에게 발행한 지분.
    pub shares_out: u64,
    pub total_shares: u64,
    /// 예치 뒤 NAV(USD × 10^6), 내림.
    pub nav_usd: u64,
}

#[event]
pub struct Redeemed {
    pub vault: Pubkey,
    pub user: Pubkey,
    pub shares_in: u64,
    pub total_shares: u64,
    /// 슬롯 순서대로 내준 수량(자산 최소 단위).
    pub amounts_out: Vec<u64>,
}

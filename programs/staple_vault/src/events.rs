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

#[event]
pub struct BasketConfigured {
    pub vault: Pubkey,
    /// 금고 이름(UTF-8, 남는 자리 0).
    pub name: [u8; 16],
    pub allocator: Pubkey,
    pub buffer_bps: u16,
    pub max_rate_apr_bps: u32,
}

#[event]
pub struct PriceGuardUpdated {
    pub vault: Pubkey,
    pub mint: Pubkey,
    pub max_price_move_bps: u16,
}

#[event]
pub struct VenueRegistered {
    pub vault: Pubkey,
    pub venue_index: u8,
    pub program: Pubkey,
    pub authority: Pubkey,
    pub max_weight_bps: u16,
}

#[event]
pub struct VenueConfigUpdated {
    pub vault: Pubkey,
    pub venue_index: u8,
    pub max_weight_bps: u16,
    pub deposits_enabled: bool,
}

#[event]
pub struct PositionAdded {
    pub vault: Pubkey,
    pub position_index: u8,
    pub venue_index: u8,
    pub mint: Pubkey,
    pub venue_state: Pubkey,
    pub receipt: Pubkey,
}

#[event]
pub struct PositionSynced {
    pub vault: Pubkey,
    pub position_index: u8,
    /// 랜딩처 장부에서 읽은 교환비(10^12 단위, 내림).
    pub venue_rate: u64,
    /// 상승 속도 상한을 적용해 금고가 쓰는 교환비.
    pub rate: u64,
    /// 랜딩처 가용 유동성(자산 최소 단위).
    pub available: u64,
}

#[event]
pub struct VenueLossRecognized {
    pub vault: Pubkey,
    pub position_index: u8,
    /// 관리자가 반영한 랜딩처 교환비(10^12 단위, 내림). 새 `peak_rate`다.
    pub venue_rate: u64,
    /// 반영 뒤 금고가 쓰는 교환비.
    pub rate: u64,
}

#[event]
pub struct PositionImpairedSet {
    pub vault: Pubkey,
    pub position_index: u8,
    pub impaired: bool,
}

#[event]
pub struct Allocated {
    pub vault: Pubkey,
    pub position_index: u8,
    /// 버퍼에서 보낸 수량(자산 최소 단위).
    pub amount: u64,
    /// 받은 영수증(몫).
    pub units: u64,
    /// 배분 뒤 NAV(단위 자산 × 10^6), 내림.
    pub nav: u64,
}

#[event]
pub struct Deallocated {
    pub vault: Pubkey,
    pub position_index: u8,
    /// 돌려준 영수증(몫).
    pub units: u64,
    /// 버퍼에 들어온 수량(자산 최소 단위).
    pub amount: u64,
}

/// `redeem_with_venues`의 leg 하나 결과.
#[event]
pub struct VenueLegSettled {
    pub vault: Pubkey,
    pub user: Pubkey,
    pub position_index: u8,
    /// 랜딩처에서 빼서 버퍼로 옮긴 영수증과 받은 수량.
    pub units_withdrawn: u64,
    pub amount_withdrawn: u64,
    /// 상환자에게 그대로 넘긴 영수증과 그 장부 가치(자산 최소 단위).
    pub units_in_kind: u64,
    pub value_in_kind: u64,
}

//! 온체인 상태.

use anchor_lang::prelude::*;

use crate::constants::MAX_ASSETS;
use crate::error::VaultError;
use crate::math::{asset_value, Rounding};

/// 금고 하나. PDA `["vault", admin]`.
///
/// 불변식:
/// - `total_shares` = 지분 mint의 발행량 + `DEAD_SHARES`(첫 예치 뒤). 첫 예치 전에는 0.
/// - 슬롯마다 `balance` <= 보관 계정의 실제 잔액. 보관 계정으로 직접 보낸 토큰은 `balance`에
///   잡히지 않으므로 NAV와 상환 수량을 바꾸지 못한다.
/// - 슬롯은 추가만 되고 지워지지 않는다. 순서도 바뀌지 않는다.
#[account]
#[derive(InitSpace)]
pub struct Vault {
    /// 자산 등록, 가격 설정, 한도 설정을 할 수 있는 유일한 키.
    /// 신뢰 가정: MVP에서는 이 키가 정한 가격을 그대로 믿는다. 예치된 자산을 꺼내거나
    /// 상환을 끄는 명령은 없다. 다만 등록할 자산을 이 키가 고르므로, 동결 권한이 있는 자산을
    /// 등록하면 상환이 막힐 수 있다(`lib.rs`의 신뢰 가정).
    pub admin: Pubkey,
    /// STAPLE 지분 토큰 mint. mint 권한은 금고 PDA뿐이고 freeze 권한은 없다.
    pub share_mint: Pubkey,
    /// 지분 총량(10^6 단위). 발행하지 않고 잠근 `DEAD_SHARES`를 포함한다.
    pub total_shares: u64,
    /// 가격 유효 시간(초). 예치는 NAV에 들어가는 모든 가격이 이 시간 안에 갱신됐을 때만 된다.
    pub max_price_age_secs: u32,
    /// 금고 PDA bump.
    pub bump: u8,
    /// 자산 슬롯.
    #[max_len(MAX_ASSETS)]
    pub assets: Vec<AssetSlot>,
}

/// 자산 슬롯 하나. 스테이블코인이든 부산 RWA 토큰이든 같은 모양으로 담는다.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct AssetSlot {
    /// 자산 mint. SPL Token과 Token-2022를 모두 받는다.
    pub mint: Pubkey,
    /// 금고 PDA가 소유한 보관 계정. PDA `["reserve", vault, mint]`.
    pub reserve: Pubkey,
    /// Pyth 가격 피드 ID 자리. MVP에서는 저장만 하고 읽지 않는다. 0으로 채우면 "없음".
    pub pyth_feed_id: [u8; 32],
    /// 토큰 1개의 USD 가격 × 10^8. 0은 허용하지 않는다.
    pub price: u64,
    /// `price`를 마지막으로 쓴 시각(Unix 초).
    pub price_updated_at: i64,
    /// 이 자산의 예치 한도(자산 최소 단위). `balance`가 이 값을 넘는 예치는 거절한다.
    pub deposit_cap: u64,
    /// 금고가 장부로 인정한 수량(자산 최소 단위). NAV와 상환은 이 값만 쓴다.
    pub balance: u64,
    /// 비중 한도(bps, 10_000 = 100%). 예치 뒤 이 자산의 가치가 NAV에서 차지하는 비율이
    /// 이 값을 넘으면 거절한다. 가격 변동으로 넘은 비중은 되돌리지 않고 추가 예치만 막는다.
    pub max_weight_bps: u16,
    /// 자산 자릿수. 등록할 때 mint에서 읽어 고정한다.
    pub decimals: u8,
    /// 예치 허용 여부. 상환에는 영향이 없다.
    pub deposits_enabled: bool,
    /// 실물자산(RWA) 슬롯 표시. 회계에는 쓰지 않고 조회 화면이 구분하는 데 쓴다.
    pub is_rwa: bool,
}

impl Vault {
    /// mint로 슬롯 위치를 찾는다.
    pub fn slot_index(&self, mint: &Pubkey) -> Result<usize> {
        self.assets
            .iter()
            .position(|slot| slot.mint == *mint)
            .ok_or_else(|| error!(VaultError::AssetNotRegistered))
    }

    /// 장부 수량과 저장된 가격으로 계산한 NAV(USD × 10^6).
    /// 슬롯마다 `rounding` 방향으로 끝수를 처리한 뒤 더한다.
    pub fn nav(&self, rounding: Rounding) -> Result<u64> {
        let mut total: u64 = 0;
        for slot in self.assets.iter() {
            let value = asset_value(slot.balance, slot.price, slot.decimals, rounding)
                .ok_or(VaultError::MathOverflow)?;
            total = total.checked_add(value).ok_or(VaultError::MathOverflow)?;
        }
        Ok(total)
    }

    /// NAV에 들어가는 가격(장부 수량이 0보다 큰 슬롯)이 모두 유효 시간 안인지.
    pub fn prices_fresh(&self, now: i64) -> bool {
        self.assets
            .iter()
            .filter(|slot| slot.balance > 0)
            .all(|slot| slot.price_is_fresh(now, self.max_price_age_secs))
    }
}

impl AssetSlot {
    /// 가격이 유효 시간 안에 갱신됐는지. 시계가 뒤로 간 경우(음수 경과)는 신선한 것으로 본다.
    pub fn price_is_fresh(&self, now: i64, max_age_secs: u32) -> bool {
        now.saturating_sub(self.price_updated_at) <= max_age_secs as i64
    }
}

/// 시연용 모의 토큰 faucet. PDA `["faucet", vault, mint]`.
///
/// 이 PDA가 모의 토큰 mint의 발행 권한을 가진다. 실제 자산은 발행 권한이 발행자에게 있으므로
/// faucet을 열 수 없다(`open_faucet`이 거절한다). 금고 회계(장부 수량, NAV, 지분)와는
/// 관계가 없다.
#[account]
#[derive(InitSpace)]
pub struct Faucet {
    /// faucet을 연 금고.
    pub vault: Pubkey,
    /// 발행할 모의 토큰 mint. 그 금고에 등록된 자산이다.
    pub mint: Pubkey,
    /// 지갑 하나가 한 번 받는 수량(자산 최소 단위).
    pub amount_per_claim: u64,
    /// faucet PDA bump.
    pub bump: u8,
}

/// faucet 수령 기록. PDA `["faucet_claim", faucet, user]`. 계정이 있으면 이미 받은 지갑이다.
#[account]
#[derive(InitSpace)]
pub struct FaucetClaim {
    /// 받은 시각(Unix 초).
    pub claimed_at: i64,
}

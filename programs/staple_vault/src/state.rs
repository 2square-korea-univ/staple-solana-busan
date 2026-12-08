//! 온체인 상태.

use anchor_lang::prelude::*;

use crate::constants::{MAX_ASSETS, MAX_POSITIONS, MAX_VENUES, NAME_LEN};
use crate::error::VaultError;
use crate::math::{asset_value, units_value, Rounding};

/// 금고 하나. PDA `["vault", admin]`.
///
/// 불변식:
/// - `total_shares` = 지분 mint의 발행량 + `DEAD_SHARES`(첫 예치 뒤). 첫 예치 전에는 0.
/// - 슬롯마다 `balance` <= 보관 계정의 실제 잔액. 보관 계정으로 직접 보낸 토큰은 `balance`에
///   잡히지 않으므로 NAV와 상환 수량을 바꾸지 못한다.
/// - 슬롯은 추가만 되고 지워지지 않는다. 순서도 바뀌지 않는다. 랜딩처와 포지션도 같다.
/// - 자산 X의 보유량 H_X = 슬롯 `balance`(버퍼) + X 포지션들의 `units × rate`.
///   NAV, 예치 한도, 비중 한도, 상환 몫은 모두 H_X로 잰다. 포지션이 없으면 H_X = `balance`.
/// - 포지션마다 `units` <= 영수증 계정(또는 랜딩처 대출 계정)의 실제 몫.
///
/// 계정 배치: `assets`까지는 이 브랜치 이전과 같다. 옛 계정은 자산이 7개 이하면 `assets` 뒤에
/// 남은 0 바이트에서 새 필드를 0으로 읽는다(포지션 없음, 배분 담당 없음, 상승 속도 상한 0).
/// 배분 담당과 상승 속도 상한은 `set_basket_config`를 부를 때까지 비어 있다. 옛 계정은 크기가
/// 그대로라 남은 바이트만큼만 랜딩처(53바이트)·포지션(147바이트)을 붙일 수 있고, 넘치면 거절된다.
/// 자산 8개를 채운 옛 계정은 새 필드 자리가 없어 읽히지 않는다. 계정을 늘리는 이전 명령이
/// 없으므로 그런 금고는 프로그램을 올리기 전에 모두 상환하고 새로 만들어야 한다.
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
    /// 금고 이름(UTF-8, 남는 자리 0). 지분 토큰 이름으로 보여 준다. 예: `staple-usd`, `staple-sol`.
    pub name: [u8; NAME_LEN as usize],
    /// 가격과 NAV의 단위 자산. 계산은 같고 표시만 다르다.
    pub numeraire: Numeraire,
    /// 버퍼와 포지션 사이에서 자금을 옮길 수 있는 키(`allocate`, `deallocate`).
    /// 신뢰 가정: 등록된 포지션 밖으로는 못 보낸다. 상한과 버퍼 안에서 어느 처에 둘지만 고른다.
    pub allocator: Pubkey,
    /// 자산마다 버퍼로 남길 비율(bps). `allocate` 뒤 버퍼 >= H_X × `buffer_bps` ÷ 10_000.
    pub buffer_bps: u16,
    /// 교환비 상승을 인정하는 속도 상한(연 bps). 동기화 사이 경과 시간에 비례해 허용한다.
    /// 하락은 제한 없이 바로 반영한다. 0이면 상승을 인정하지 않는다.
    pub max_rate_apr_bps: u32,
    /// 슬롯 순서대로, `set_price` 한 번에 바꿀 수 있는 가격 폭(bps). 0이면 제한 없음.
    pub max_price_move_bps: [u16; MAX_ASSETS as usize],
    /// 랜딩처. 추가만 된다.
    #[max_len(MAX_VENUES)]
    pub venues: Vec<Venue>,
    /// 포지션(자산 × 랜딩처). 추가만 된다.
    #[max_len(MAX_POSITIONS)]
    pub positions: Vec<Position>,
}

/// 가격과 NAV의 단위 자산.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Numeraire {
    /// 가격은 USD × 10^8, NAV는 USD × 10^6.
    Usd,
    /// 가격은 SOL × 10^8(LST는 교환비), NAV는 SOL × 10^6.
    Sol,
}

/// 랜딩처 종류. 종류마다 `adapters`에 어댑터가 하나 있다.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum VenueKind {
    /// 옮길 수 있는 영수증 토큰을 주는 준비금(Kamino·Save 모양). 로컬 모의 프로그램.
    MockCToken,
    /// 랜딩처 안의 대출 계정에 몫만 적는 은행(marginfi 모양). 로컬 모의 프로그램.
    MockShares,
}

/// 랜딩처 하나.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct Venue {
    pub kind: VenueKind,
    /// 랜딩처 프로그램 ID. 종류가 정한다(어댑터가 그 프로그램의 계정 배치만 읽는다).
    pub program: Pubkey,
    /// 이 랜딩처에 둔 가치 ÷ NAV의 상한(bps). `allocate`가 검사한다.
    pub max_weight_bps: u16,
    /// 새 배분 허용 여부. 회수(`deallocate`)와 상환에는 영향이 없다.
    pub deposits_enabled: bool,
    /// 표시용 이름(UTF-8, 남는 자리 0).
    pub label: [u8; NAME_LEN as usize],
    /// 랜딩처 권한 PDA `["venue_auth", vault, [venue_index]]`의 bump.
    pub authority_bump: u8,
}

/// 포지션 하나: 자산 하나를 랜딩처 하나에 맡긴 몫.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct Position {
    /// 자산 슬롯 위치.
    pub asset_index: u8,
    /// 랜딩처 위치.
    pub venue_index: u8,
    /// 랜딩처의 상태 계정(cToken형은 준비금, 몫형은 은행).
    pub venue_state: Pubkey,
    /// 몫을 담은 계정(cToken형은 영수증 토큰 계정 PDA, 몫형은 랜딩처의 대출 계정).
    pub receipt: Pubkey,
    /// 중간 토큰 계정 PDA. 랜딩처 권한 PDA가 가진다.
    pub staging: Pubkey,
    /// 금고가 장부로 인정한 영수증(몫) 수량. NAV와 상환은 이 값만 쓴다.
    pub units: u64,
    /// 평가 교환비(10^12 단위, 내림). 랜딩처 장부에서 읽고 상승 속도 상한을 적용한 값.
    pub rate: u64,
    /// `rate`를 마지막으로 동기화한 시각(Unix 초).
    pub rate_updated_at: i64,
    /// 마지막 동기화 때 랜딩처의 가용 유동성(자산 최소 단위). 조회용.
    pub available: u64,
    /// 관리자가 회수 불확실로 표시한 포지션. NAV와 상환 몫에서 0으로 본다.
    pub impaired: bool,
    /// 이 슬롯에서 처음 동기화하기 전의 `rate`(10^12 단위). 같은 슬롯 안에서 랜딩처 교환비를
    /// 잠깐 낮췄다 되돌리는 조작(플래시 대출, 한 번에 처리되는 트랜잭션 묶음)을 알아보는 기준이다.
    /// 예치와 상환의 랜딩처 leg는 랜딩처 교환비가 이 값보다 낮으면 거절한다(`VenueRateFell`).
    pub slot_start_rate: u64,
    /// `slot_start_rate`를 잡은 슬롯.
    pub rate_slot: u64,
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

    /// 자산 `index`의 보유량 H_X(자산 최소 단위) = 버퍼 + 손상 표시가 없는 포지션의 평가액.
    /// 포지션 평가액은 저장된 교환비로 재고 `rounding` 방향으로 끝수를 처리한다.
    pub fn holding(&self, index: usize, rounding: Rounding) -> Result<u64> {
        self.holding_at(index, rounding, &[])
    }

    /// `holding`과 같되 포지션 `i`를 `rates[i]` 교환비로 잰다. `rates`가 비면 저장된 교환비.
    /// 예치 가격에 랜딩처 현재 교환비(`sync_all`이 돌려준 값)를 쓸 때 부른다.
    pub fn holding_at(&self, index: usize, rounding: Rounding, rates: &[u64]) -> Result<u64> {
        let mut total = self.assets[index].balance;
        for (position_index, position) in self.positions.iter().enumerate() {
            if position.asset_index as usize != index || position.impaired {
                continue;
            }
            let rate = rates.get(position_index).copied().unwrap_or(position.rate);
            let value =
                units_value(position.units, rate, rounding).ok_or(VaultError::MathOverflow)?;
            total = total.checked_add(value).ok_or(VaultError::MathOverflow)?;
        }
        Ok(total)
    }

    /// 보유량과 저장된 가격으로 계산한 NAV(단위 자산 × 10^6).
    /// 슬롯마다 `rounding` 방향으로 끝수를 처리한 뒤 더한다. 포지션이 없으면 장부 수량 × 가격.
    pub fn nav(&self, rounding: Rounding) -> Result<u64> {
        self.nav_at(rounding, &[])
    }

    /// `nav`와 같되 포지션 교환비로 `rates`를 쓴다(`holding_at` 참고).
    pub fn nav_at(&self, rounding: Rounding, rates: &[u64]) -> Result<u64> {
        let mut total: u64 = 0;
        for (index, slot) in self.assets.iter().enumerate() {
            let value = asset_value(
                self.holding_at(index, rounding, rates)?,
                slot.price,
                slot.decimals,
                rounding,
            )
            .ok_or(VaultError::MathOverflow)?;
            total = total.checked_add(value).ok_or(VaultError::MathOverflow)?;
        }
        Ok(total)
    }

    /// NAV에 들어가는 가격(보유량이 0보다 큰 슬롯)이 모두 유효 시간 안인지.
    /// 보유량을 계산하다 넘침이 나면 그 슬롯의 가격도 신선해야 하는 것으로 본다.
    pub fn prices_fresh(&self, now: i64) -> bool {
        self.assets.iter().enumerate().all(|(index, slot)| {
            let held = self
                .holding(index, Rounding::Down)
                .map_or(true, |amount| amount > 0);
            !held || slot.price_is_fresh(now, self.max_price_age_secs)
        })
    }

    /// NAV에 들어가는 교환비(몫이 있고 손상 표시가 없는 포지션)가 모두 유효 시간 안인지.
    /// 교환비도 가격과 같은 `max_price_age_secs`를 쓴다.
    pub fn rates_fresh(&self, now: i64) -> bool {
        self.positions
            .iter()
            .filter(|position| position.units > 0 && !position.impaired)
            .all(|position| {
                now.saturating_sub(position.rate_updated_at) <= self.max_price_age_secs as i64
            })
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

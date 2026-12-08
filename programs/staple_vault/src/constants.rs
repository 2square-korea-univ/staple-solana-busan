//! 단위와 PDA seed.
//!
//! 이 프로그램의 모든 금액은 정수다. 소수점은 아래 자릿수 상수로만 해석한다.

use anchor_lang::prelude::*;

/// 금고 PDA seed. 전체 seed는 `["vault", admin]`.
/// 관리자 키를 seed에 넣어, 배포 직후 남이 먼저 초기화해 관리자 자리를 가로채는 일을 막는다.
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";

/// STAPLE 지분 토큰 mint PDA seed. 전체 seed는 `["share_mint", vault]`.
#[constant]
pub const SHARE_MINT_SEED: &[u8] = b"share_mint";

/// 자산 보관 계정 PDA seed. 전체 seed는 `["reserve", vault, asset_mint]`.
#[constant]
pub const RESERVE_SEED: &[u8] = b"reserve";

/// 시연용 모의 토큰 faucet PDA seed. 전체 seed는 `["faucet", vault, asset_mint]`.
/// 이 PDA가 모의 토큰 mint의 발행 권한을 가진다.
#[constant]
pub const FAUCET_SEED: &[u8] = b"faucet";

/// faucet 수령 기록 PDA seed. 전체 seed는 `["faucet_claim", faucet, user]`.
/// 이 계정이 있으면 그 지갑은 그 faucet에서 이미 받았다.
#[constant]
pub const FAUCET_CLAIM_SEED: &[u8] = b"faucet_claim";

/// 금고 하나가 담을 수 있는 자산 슬롯 수.
/// 상환은 모든 슬롯의 계정 3개(mint, 보관 계정, 받는 계정)를 한 트랜잭션에 실어야 한다.
/// 슬롯 8개 상환은 지분 주인이 수수료도 낼 때(서명 1개) 기존 형식 트랜잭션 한도(1232바이트)
/// 안에 들어온다. 수수료 납부자가 따로 서명하면 1243바이트로 한도를 넘으므로 주소 조회
/// 테이블(v0 트랜잭션)을 써야 한다. 두 경우 모두 테스트가 고정한다.
#[constant]
pub const MAX_ASSETS: u8 = 8;

/// 가격 자릿수. 가격은 "토큰 1개(소수점 적용 후)의 USD 값 × 10^8"이다.
/// 예: 1.00 USD = 100_000_000. Pyth의 USD 피드가 흔히 쓰는 지수(-8)와 같다.
#[constant]
pub const PRICE_DECIMALS: u8 = 8;

/// 가치(USD) 자릿수. NAV와 예치 가치는 "USD × 10^6"(마이크로 USD)이다.
#[constant]
pub const VALUE_DECIMALS: u8 = 6;

/// STAPLE 지분 토큰 자릿수. 첫 예치에서 1 STAPLE = 1 USD로 시작한다.
#[constant]
pub const SHARE_DECIMALS: u8 = 6;

/// 첫 예치 때 누구에게도 주지 않고 `total_shares`에만 더해 두는 지분(0.001 STAPLE).
/// 지분 총량이 0으로 돌아가지 못하게 해서, 총량이 아주 작을 때 지분 가격을 부풀려
/// 다음 예치자의 반올림 손실을 키우는 공격의 비용을 올린다.
#[constant]
pub const DEAD_SHARES: u64 = 1_000;

/// 등록할 수 있는 자산의 최대 자릿수. 10^(decimals + 2)가 u128 안에 넉넉히 들어온다.
#[constant]
pub const MAX_ASSET_DECIMALS: u8 = 18;

/// 비중 한도의 분모. 10_000 = 100%.
#[constant]
pub const BPS_DENOMINATOR: u16 = 10_000;

/// 랜딩처 전용 권한 PDA seed. 전체 seed는 `["venue_auth", vault, [venue_index]]`.
/// 랜딩처 CPI에는 금고 PDA 대신 이 PDA만 서명한다. 이 PDA가 가진 계정은 그 랜딩처의
/// 중간 계정과 영수증 계정뿐이라, 랜딩처 프로그램이 받은 서명으로 건드릴 수 있는 범위가
/// 그 랜딩처에 맡긴 몫으로 묶인다.
#[constant]
pub const VENUE_AUTH_SEED: &[u8] = b"venue_auth";

/// 포지션 중간 계정 PDA seed. 전체 seed는 `["stage", vault, venue_state]`.
/// 보관 계정 → 중간 계정 → 랜딩처 순서로 보낸다. 평소 잔액은 0이다.
#[constant]
pub const STAGE_SEED: &[u8] = b"stage";

/// cToken형 포지션의 영수증 토큰 계정 PDA seed. 전체 seed는 `["receipt", vault, venue_state]`.
#[constant]
pub const RECEIPT_SEED: &[u8] = b"receipt";

/// 금고 하나에 등록할 수 있는 랜딩처 수.
#[constant]
pub const MAX_VENUES: u8 = 4;

/// 금고 하나에 둘 수 있는 포지션(자산 × 랜딩처) 수.
#[constant]
pub const MAX_POSITIONS: u8 = 8;

/// 교환비 자릿수. 교환비는 "영수증 1단위가 갚을 자산 최소 단위 수 × 10^12"다.
#[constant]
pub const RATE_DECIMALS: u8 = 12;

/// 교환비 1.0 = 10^12.
pub const RATE_SCALE: u64 = 1_000_000_000_000;

/// 교환비 상승 속도 상한(`max_rate_apr_bps`)의 1년. 365일.
pub const SECONDS_PER_YEAR: u64 = 31_536_000;

/// `redeem_with_venues`의 leg 하나가 쓰는 remaining account 수.
/// `[랜딩처 프로그램, 랜딩처 상태(쓰기), 랜딩처 유동성 계정(쓰기), 영수증 mint(쓰기),
///   포지션 영수증(쓰기), 포지션 중간 계정(쓰기), 랜딩처 권한 PDA, 상환자 영수증 계정(쓰기)]`
#[constant]
pub const LEG_ACCOUNTS: u8 = 8;

/// 금고 이름 길이(바이트). UTF-8, 남는 자리는 0.
#[constant]
pub const NAME_LEN: u8 = 16;

/// `initialize_vault`가 쓰는 교환비 상승 속도 상한(연 20%). 포지션이 없으면 쓰이지 않는다.
pub const DEFAULT_MAX_RATE_APR_BPS: u32 = 2_000;

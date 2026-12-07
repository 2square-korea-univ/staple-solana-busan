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

//! 금고 회계의 정수 연산.
//!
//! 반올림 원칙: 사용자에게 주는 값은 내림, 사용자와 견주는 금고 쪽 값은 올림.
//!
//! | 계산 | 방향 | 이유 |
//! | --- | --- | --- |
//! | 예치 자산의 USD 가치 | 내림 | 예치자가 인정받는 가치가 실제보다 크지 않다 |
//! | 지분 계산의 분모 NAV | 올림 | 기존 보유자 몫을 실제보다 작게 잡지 않는다 |
//! | 발행 지분 | 내림 | 남는 끝수는 금고(기존 보유자)에 남는다 |
//! | 상환 자산 수량 | 내림 | 남는 끝수는 금고(남은 보유자)에 남는다 |
//! | 조회용 NAV | 내림 | 보여 주는 값이 실제보다 크지 않다 |
//! | 비중 한도 검사 | 자산 가치 올림, NAV 내림 | 경계에서는 거절한다 |
//!
//! 모든 함수는 넘침이 나면 `None`을 돌려준다. 호출부가 `MathOverflow`로 바꾼다.

use crate::constants::{BPS_DENOMINATOR, DEAD_SHARES, PRICE_DECIMALS, VALUE_DECIMALS};

/// 나눗셈 끝수 처리 방향.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Rounding {
    Down,
    Up,
}

/// `a * b / denominator`를 u128로 계산해 u64로 돌려준다.
/// u64 두 개의 곱은 u128을 넘지 않으므로 중간 넘침은 없다.
fn mul_div(a: u64, b: u64, denominator: u128, rounding: Rounding) -> Option<u64> {
    if denominator == 0 {
        return None;
    }
    let numerator = (a as u128).checked_mul(b as u128)?;
    let quotient = numerator / denominator;
    let rounded = if rounding == Rounding::Up && numerator % denominator != 0 {
        quotient.checked_add(1)?
    } else {
        quotient
    };
    u64::try_from(rounded).ok()
}

/// 자산 수량의 USD 가치(10^6 단위).
///
/// - `amount`: 자산 최소 단위 수량
/// - `price`: 토큰 1개의 USD 가격 × 10^8
/// - `decimals`: 자산 자릿수(최대 18)
///
/// 값 = amount × price ÷ 10^(decimals + 8 − 6)
pub fn asset_value(amount: u64, price: u64, decimals: u8, rounding: Rounding) -> Option<u64> {
    let exponent = (decimals as u32)
        .checked_add(PRICE_DECIMALS as u32)?
        .checked_sub(VALUE_DECIMALS as u32)?;
    let denominator = 10u128.checked_pow(exponent)?;
    mul_div(amount, price, denominator, rounding)
}

/// 예치로 발행할 지분.
///
/// 돌려주는 값은 `(예치자에게 발행할 지분, total_shares 증가분)`이다.
///
/// - 첫 예치(`total_shares == 0`): 1 USD = 1 STAPLE. 증가분은 `value_in`이고 그중
///   `DEAD_SHARES`는 발행하지 않는다. `value_in <= DEAD_SHARES`면 `None`.
/// - 그 뒤: `value_in × total_shares ÷ nav_ceil`을 내림한다. `nav_ceil`은 예치 전 NAV의 올림값.
///
/// 발행 지분이 0이면 호출부가 거절해야 한다(자산만 받고 지분을 안 주는 일을 막는다).
pub fn shares_for_deposit(value_in: u64, total_shares: u64, nav_ceil: u64) -> Option<(u64, u64)> {
    if total_shares == 0 {
        let to_user = value_in.checked_sub(DEAD_SHARES)?;
        if to_user == 0 {
            return None;
        }
        return Some((to_user, value_in));
    }
    let shares = mul_div(value_in, total_shares, nav_ceil as u128, Rounding::Down)?;
    Some((shares, shares))
}

/// 지분 `shares`를 태울 때 자산 하나에서 내줄 수량. `balance × shares ÷ total_shares` 내림.
/// 가격을 쓰지 않는다. 그래서 가격이 틀리거나 오래돼도 상환 수량은 달라지지 않는다.
pub fn redeem_amount(balance: u64, shares: u64, total_shares: u64) -> Option<u64> {
    if shares > total_shares {
        return None;
    }
    mul_div(balance, shares, total_shares as u128, Rounding::Down)
}

/// 비중 한도 검사. `asset_value_ceil ÷ nav_floor <= max_weight_bps ÷ 10_000`이면 `true`.
/// 나눗셈 없이 교차 곱으로 견준다.
///
/// 한도가 100%면 검사하지 않는다. 자산 가치는 올림, NAV는 내림이라 자산이 하나뿐일 때
/// 끝수 1 차이로 100%를 넘는 것처럼 보일 수 있기 때문이다.
pub fn within_weight_cap(asset_value_ceil: u64, nav_floor: u64, max_weight_bps: u16) -> bool {
    if max_weight_bps >= BPS_DENOMINATOR {
        return true;
    }
    let left = (asset_value_ceil as u128) * (BPS_DENOMINATOR as u128);
    let right = (nav_floor as u128) * (max_weight_bps as u128);
    left <= right
}

/// 지분 1개(10^6 최소 단위)의 USD 가격(10^6 단위), 내림.
/// 지분이 없으면 시작 가격 1 USD를 돌려준다.
pub fn share_price(nav_floor: u64, total_shares: u64) -> Option<u64> {
    const ONE_SHARE: u64 = 1_000_000;
    if total_shares == 0 {
        return Some(ONE_SHARE);
    }
    mul_div(nav_floor, ONE_SHARE, total_shares as u128, Rounding::Down)
}

#[cfg(test)]
mod tests {
    use super::*;

    const USD: u64 = 100_000_000; // 1.00 USD, 10^8 단위

    #[test]
    fn value_of_one_usdc_is_one_dollar() {
        assert_eq!(
            asset_value(1_000_000, USD, 6, Rounding::Down),
            Some(1_000_000)
        );
        assert_eq!(
            asset_value(1_000_000, USD, 6, Rounding::Up),
            Some(1_000_000)
        );
    }

    #[test]
    fn value_rounds_down_for_the_depositor_and_up_for_the_vault() {
        // 9자리 토큰 1 최소 단위, 10 USD: 10^-8 USD → 내림 0, 올림 1
        assert_eq!(asset_value(1, 10 * USD, 9, Rounding::Down), Some(0));
        assert_eq!(asset_value(1, 10 * USD, 9, Rounding::Up), Some(1));
        // 딱 떨어지면 두 방향이 같다
        assert_eq!(asset_value(100, 10 * USD, 9, Rounding::Down), Some(1));
        assert_eq!(asset_value(100, 10 * USD, 9, Rounding::Up), Some(1));
        // 경계 바로 아래와 위
        assert_eq!(asset_value(99, 10 * USD, 9, Rounding::Down), Some(0));
        assert_eq!(asset_value(101, 10 * USD, 9, Rounding::Up), Some(2));
    }

    #[test]
    fn value_handles_zero_and_eighteen_decimals() {
        // 자릿수 0: 토큰 1개 = 최소 단위 1
        assert_eq!(asset_value(3, 2 * USD, 0, Rounding::Down), Some(6_000_000));
        // 자릿수 18: 1 토큰 = 10^18 최소 단위
        assert_eq!(
            asset_value(1_000_000_000_000_000_000, USD, 18, Rounding::Down),
            Some(1_000_000)
        );
    }

    #[test]
    fn value_overflow_returns_none() {
        // 자릿수 0에서 u64::MAX 개 × u64::MAX 가격은 u64 가치를 넘는다
        assert_eq!(asset_value(u64::MAX, u64::MAX, 0, Rounding::Down), None);
    }

    #[test]
    fn first_deposit_locks_dead_shares() {
        assert_eq!(
            shares_for_deposit(100_000_000, 0, 0),
            Some((100_000_000 - DEAD_SHARES, 100_000_000))
        );
        // 딱 DEAD_SHARES만큼이면 예치자 몫이 0이라 거절
        assert_eq!(shares_for_deposit(DEAD_SHARES, 0, 0), None);
        assert_eq!(shares_for_deposit(DEAD_SHARES - 1, 0, 0), None);
        assert_eq!(
            shares_for_deposit(DEAD_SHARES + 1, 0, 0),
            Some((1, DEAD_SHARES + 1))
        );
    }

    #[test]
    fn later_deposit_rounds_shares_down() {
        // NAV 3, 지분 2 → 가치 2 예치는 4/3 = 1.33… 지분, 내림해서 1
        assert_eq!(shares_for_deposit(2, 2, 3), Some((1, 1)));
        // 가치 1 예치는 0.66… 지분 → 0 (호출부가 거절)
        assert_eq!(shares_for_deposit(1, 2, 3), Some((0, 0)));
        // 지분이 있는데 NAV가 0이면 계산할 수 없다
        assert_eq!(shares_for_deposit(1, 2, 0), None);
    }

    #[test]
    fn deposit_never_lowers_nav_per_share() {
        // (nav + value) / (shares + minted) >= nav / shares 를 교차 곱으로 확인
        let cases = [
            (1u64, 1u64, 1u64),
            (7, 3, 10),
            (1_000_003, 999_983, 1_000_000_007),
            (123_456_789, 100_000_000, 100_000_001),
            (u32::MAX as u64, 1_001, 17),
        ];
        for (value_in, total_shares, nav) in cases {
            let (minted, _) = shares_for_deposit(value_in, total_shares, nav).unwrap();
            let left = (nav as u128 + value_in as u128) * total_shares as u128;
            let right = nav as u128 * (total_shares as u128 + minted as u128);
            assert!(left >= right, "case {value_in} {total_shares} {nav}");
        }
    }

    #[test]
    fn redeem_rounds_down_and_never_exceeds_pro_rata() {
        assert_eq!(redeem_amount(10, 1, 3), Some(3));
        assert_eq!(redeem_amount(10, 3, 3), Some(10));
        assert_eq!(redeem_amount(0, 1, 3), Some(0));
        assert_eq!(redeem_amount(1, 1, 3), Some(0));
        // 가진 것보다 많은 지분은 계산하지 않는다
        assert_eq!(redeem_amount(10, 4, 3), None);
        assert_eq!(redeem_amount(10, 1, 0), None);
    }

    #[test]
    fn redeem_never_lowers_remaining_balance_per_share() {
        // (balance - out) / (total - shares) >= balance / total
        let cases = [
            (10u64, 1u64, 3u64),
            (1_000_000_007, 999, 1_000_003),
            (u64::MAX, 1, u64::MAX),
            (5, 2, 7),
        ];
        for (balance, shares, total) in cases {
            let out = redeem_amount(balance, shares, total).unwrap();
            let left = (balance - out) as u128 * total as u128;
            let right = balance as u128 * (total - shares) as u128;
            assert!(left >= right, "case {balance} {shares} {total}");
        }
    }

    #[test]
    fn weight_cap_is_inclusive_at_the_boundary() {
        // 40 / 100 = 40% → 한도 4000bps 통과, 3999bps 거절
        assert!(within_weight_cap(40, 100, 4_000));
        assert!(!within_weight_cap(40, 100, 3_999));
        // 한도 100%는 끝수 차이가 나도 통과
        assert!(within_weight_cap(100, 100, 10_000));
        assert!(within_weight_cap(101, 100, 10_000));
        // 한도가 100% 미만이면 NAV 0에서 0보다 큰 자산 가치는 통과하지 못한다
        assert!(!within_weight_cap(1, 0, 9_999));
    }

    #[test]
    fn share_price_starts_at_one_dollar_and_rounds_down() {
        assert_eq!(share_price(0, 0), Some(1_000_000));
        assert_eq!(share_price(100_000_000, 100_000_000), Some(1_000_000));
        assert_eq!(share_price(10, 3), Some(3_333_333));
    }
}

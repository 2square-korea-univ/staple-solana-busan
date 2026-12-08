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
//! | 포지션 평가액(영수증 × 교환비) | NAV 방향을 따른다 | 위와 같다 |
//! | 교환비(랜딩처 장부에서 읽기) | 내림 | 금고가 인정하는 값이 랜딩처가 갚을 값보다 크지 않다 |
//! | 예치 가격의 NAV에 쓰는 교환비 | 랜딩처 현재 값(저장값 이상) | 상승 속도 상한에 눌린 낮은 교환비로 지분을 싸게 사지 못한다 |
//! | 버퍼 검사 | 보유량 올림 | 경계에서는 거절한다 |
//! | in-kind로 줄 영수증 수 | 랜딩처 현재 교환비로, 내림 | 받는 영수증의 실제 가치가 모자란 양을 넘지 않는다 |
//! | 랜딩처에서 뺄 영수증 수 | 필요량 올림, 가용량 내림 | 모자라지 않게 빼고, 랜딩처가 거절할 만큼은 빼지 않는다 |
//!
//! 모든 함수는 넘침이 나면 `None`을 돌려준다. 호출부가 `MathOverflow`로 바꾼다.

use crate::constants::{
    BPS_DENOMINATOR, DEAD_SHARES, PRICE_DECIMALS, RATE_SCALE, SECONDS_PER_YEAR, VALUE_DECIMALS,
};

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

/// 영수증 `units`의 자산 수량. `units × rate ÷ 10^12`.
/// `rate`는 영수증 1단위가 갚을 자산 최소 단위 수 × 10^12.
pub fn units_value(units: u64, rate: u64, rounding: Rounding) -> Option<u64> {
    mul_div(units, rate, RATE_SCALE as u128, rounding)
}

/// 랜딩처 장부(총 유동성, 영수증 총량)에서 읽은 교환비(10^12 단위), 내림.
/// 영수증이 하나도 없으면 1.0으로 본다(그때 금고의 몫도 0이다).
pub fn rate_from(total_underlying: u64, total_units: u64) -> Option<u64> {
    if total_units == 0 {
        return Some(RATE_SCALE);
    }
    mul_div(
        total_underlying,
        RATE_SCALE,
        total_units as u128,
        Rounding::Down,
    )
}

/// 교환비 상승 속도 상한을 적용한다.
///
/// 하락은 그대로 받는다(가치를 낮게 잡는 쪽이라 안전하다). 상승은 직전 값에서
/// `직전 값 × max_apr_bps × 경과 초 ÷ 1년`만큼까지만 받는다. 경과 시간은 1년으로 자른다.
/// 직전 값에 비례하므로 손실로 0이 된 교환비는 오르지 않고, 아주 낮아진 교환비도 사실상 그대로다.
/// 랜딩처가 장부를 부풀려도 그 포지션의 평가액은 늘지 않는다. 실제로 회복된 가치는 배분 담당이
/// `deallocate`로 빼 와야 버퍼에 들어온다.
pub fn guard_rate(old_rate: u64, new_rate: u64, elapsed_secs: i64, max_apr_bps: u32) -> u64 {
    if new_rate <= old_rate {
        return new_rate;
    }
    let elapsed = (elapsed_secs.max(0) as u64).min(SECONDS_PER_YEAR);
    let growth = (old_rate as u128) * (max_apr_bps as u128) * (elapsed as u128)
        / ((BPS_DENOMINATOR as u128) * (SECONDS_PER_YEAR as u128));
    let allowed = (old_rate as u128).saturating_add(growth);
    (new_rate as u128).min(allowed) as u64
}

/// 랜딩처에서 `value`만큼 이상 받으려면 태울 영수증 수. `value × 총 영수증 ÷ 총 유동성`, 올림.
/// 랜딩처는 `영수증 × 총 유동성 ÷ 총 영수증`을 내림해 갚으므로 이만큼이면 모자라지 않다.
pub fn units_to_cover(value: u64, total_underlying: u64, total_units: u64) -> Option<u64> {
    mul_div(value, total_units, total_underlying as u128, Rounding::Up)
}

/// 랜딩처 장부 교환비로 `value` 이하의 가치가 되는 최대 영수증 수. `value × 총 영수증 ÷ 총 유동성`, 내림.
/// 가용 유동성 안에서 뺄 수 있는 수와 in-kind로 줄 수에 쓴다.
pub fn units_worth_at_most(value: u64, total_underlying: u64, total_units: u64) -> Option<u64> {
    mul_div(value, total_units, total_underlying as u128, Rounding::Down)
}

/// 랜딩처 장부(총 유동성, 영수증 총량)와 하한 교환비 `floor_rate`(10^12 단위) 중 높은 교환비를
/// 같은 (총 유동성, 영수증 총량) 꼴로 돌려준다. 장부가 높으면 장부 그대로라 끝수 없이 계산된다.
/// 같은 트랜잭션 안에서 랜딩처 교환비를 잠깐 낮춰도 그보다 낮게 세지 않게 할 때 쓴다.
pub fn upper_book(total_underlying: u64, total_units: u64, floor_rate: u64) -> (u64, u64) {
    let floor_side = (floor_rate as u128) * (total_units as u128);
    let book_side = (total_underlying as u128) * (RATE_SCALE as u128);
    if floor_side > book_side {
        (floor_rate, RATE_SCALE)
    } else {
        (total_underlying, total_units)
    }
}

/// 영수증 `units`가 랜딩처 장부 교환비로 갚을 자산 수량. `units × 총 유동성 ÷ 총 영수증`.
pub fn venue_units_value(
    units: u64,
    total_underlying: u64,
    total_units: u64,
    rounding: Rounding,
) -> Option<u64> {
    mul_div(units, total_underlying, total_units as u128, rounding)
}

/// 가격 변동 폭 검사. `max_move_bps`가 0이면 제한 없음.
/// `|새 가격 − 옛 가격| × 10_000 <= 옛 가격 × max_move_bps`면 `true`.
pub fn price_move_ok(old_price: u64, new_price: u64, max_move_bps: u16) -> bool {
    if max_move_bps == 0 {
        return true;
    }
    let diff = old_price.abs_diff(new_price) as u128;
    diff * (BPS_DENOMINATOR as u128) <= (old_price as u128) * (max_move_bps as u128)
}

/// 버퍼 검사. `idle × 10_000 >= holding_ceil × buffer_bps`면 `true`.
pub fn buffer_ok(idle: u64, holding_ceil: u64, buffer_bps: u16) -> bool {
    (idle as u128) * (BPS_DENOMINATOR as u128) >= (holding_ceil as u128) * (buffer_bps as u128)
}

/// 지분 1개당 보유량이 줄지 않았는지. `after × shares_before >= before × shares_after`.
/// 지분 총량이 0이 되면 남은 보유자가 없으므로 `true`.
pub fn per_share_not_lower(before: u64, shares_before: u64, after: u64, shares_after: u64) -> bool {
    (after as u128) * (shares_before as u128) >= (before as u128) * (shares_after as u128)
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

    const ONE: u64 = RATE_SCALE;

    #[test]
    fn rate_is_read_from_the_venue_books_and_rounds_down() {
        assert_eq!(rate_from(0, 0), Some(ONE));
        assert_eq!(rate_from(105, 100), Some(1_050_000_000_000));
        // 1/3 = 0.333… → 내림
        assert_eq!(rate_from(1, 3), Some(333_333_333_333));
        assert_eq!(units_value(3, 333_333_333_333, Rounding::Down), Some(0));
        assert_eq!(units_value(3, 333_333_333_333, Rounding::Up), Some(1));
        assert_eq!(
            units_value(100, 1_050_000_000_000, Rounding::Down),
            Some(105)
        );
    }

    #[test]
    fn rate_growth_is_capped_by_elapsed_time_and_drops_pass_through() {
        let year = SECONDS_PER_YEAR as i64;
        // 연 10% 상한, 1년 경과: 1.0 → 최대 1.1
        assert_eq!(guard_rate(ONE, 2 * ONE, year, 1_000), ONE + ONE / 10);
        // 반년이면 5%까지
        assert_eq!(guard_rate(ONE, 2 * ONE, year / 2, 1_000), ONE + ONE / 20);
        // 상한 안의 상승은 그대로
        assert_eq!(guard_rate(ONE, ONE + 1, year, 1_000), ONE + 1);
        // 하락은 그대로
        assert_eq!(guard_rate(ONE, ONE / 2, 0, 1_000), ONE / 2);
        assert_eq!(guard_rate(ONE, 0, 0, 1_000), 0);
        // 직전 값에 비례해서만 오른다. 0이 된 교환비는 오르지 않는다
        assert_eq!(guard_rate(0, 5 * ONE, 0, 1_000), 0);
        assert_eq!(guard_rate(0, 5 * ONE, year, 1_000), 0);
        assert_eq!(
            guard_rate(ONE / 100, ONE, year, 1_000),
            ONE / 100 + ONE / 1_000
        );
        // 경과 0초나 시계가 뒤로 가면 상승을 인정하지 않는다
        assert_eq!(guard_rate(ONE, 2 * ONE, 0, 1_000), ONE);
        assert_eq!(guard_rate(ONE, 2 * ONE, -5, 1_000), ONE);
        // 1년을 넘는 경과는 1년으로 자른다
        assert_eq!(guard_rate(ONE, 3 * ONE, 10 * year, 10_000), 2 * ONE);
        // 상한 0이면 상승을 인정하지 않는다
        assert_eq!(guard_rate(ONE, 2 * ONE, year, 0), ONE);
    }

    #[test]
    fn venue_withdraw_sizing_covers_the_need_and_stays_within_liquidity() {
        // 총 유동성 105, 총 영수증 100 (교환비 1.05)
        let (l, s) = (105u64, 100u64);
        for need in 1..=105u64 {
            let units = units_to_cover(need, l, s).unwrap();
            // 랜딩처가 갚는 양(내림)이 필요량 이상
            assert!(units * l / s >= need, "need {need}");
            // 하나 적게 빼면 모자란다
            assert!((units - 1) * l / s < need, "need {need}");
        }
        for available in 0..=105u64 {
            let units = units_worth_at_most(available, l, s).unwrap();
            assert!(units * l / s <= available, "available {available}");
            assert_eq!(
                venue_units_value(units, l, s, Rounding::Down),
                Some(units * l / s)
            );
        }
    }

    #[test]
    fn in_kind_units_are_worth_at_most_the_shortfall_at_the_venue_rate() {
        // 랜딩처 장부 1,100 / 1,000 (교환비 1.10). 저장된 교환비는 상한에 눌려 1.05.
        let (l, s) = (1_100u64, 1_000u64);
        let stored = 1_050_000_000_000u64;
        let held = 1_000u64;
        for shortfall in 1..=1_100u64 {
            let k = units_worth_at_most(shortfall, l, s).unwrap().min(held);
            let worth = venue_units_value(k, l, s, Rounding::Down).unwrap();
            // 상환자가 받는 영수증의 랜딩처 가치는 모자란 양을 넘지 않는다
            assert!(worth <= shortfall, "shortfall {shortfall}");
            // 남는 끝수는 영수증 1단위 가치(올림) 이하
            assert!(shortfall - worth <= l.div_ceil(s), "shortfall {shortfall}");
            // 저장된 교환비로 세면 더 많이 줘야 한다(그래서 그 값으로 세지 않는다)
            let k_stored = mul_div(shortfall, RATE_SCALE, stored as u128, Rounding::Down)
                .unwrap()
                .min(held);
            assert!(k_stored >= k, "shortfall {shortfall}");
            // 장부 감소분(저장된 교환비)은 랜딩처 가치 + 1을 넘지 않는다
            let drop = units_value(held, stored, Rounding::Down).unwrap()
                - units_value(held - k, stored, Rounding::Down).unwrap();
            assert!(drop <= worth + 1, "shortfall {shortfall}");
        }
    }

    #[test]
    fn upper_book_takes_the_higher_rate() {
        // 장부 1.10 > 하한 1.05: 장부 그대로
        assert_eq!(upper_book(1_100, 1_000, 1_050_000_000_000), (1_100, 1_000));
        // 장부가 1.00으로 잠깐 내려가도 하한 1.05로 센다
        assert_eq!(
            upper_book(1_000, 1_000, 1_050_000_000_000),
            (1_050_000_000_000, RATE_SCALE)
        );
        // 같으면 장부 그대로
        assert_eq!(upper_book(1_050, 1_000, 1_050_000_000_000), (1_050, 1_000));
        let (l, s) = upper_book(1_000, 1_000, 1_050_000_000_000);
        assert_eq!(units_worth_at_most(105, l, s), Some(100));
        assert_eq!(venue_units_value(100, l, s, Rounding::Down), Some(105));
    }

    #[test]
    fn price_move_buffer_and_per_share_checks_are_inclusive() {
        assert!(price_move_ok(100, 101, 100));
        assert!(price_move_ok(100, 99, 100));
        assert!(!price_move_ok(100, 102, 100));
        assert!(price_move_ok(100, 1_000, 0));
        // 버퍼 20%: 20/100 통과, 19/100 거절
        assert!(buffer_ok(20, 100, 2_000));
        assert!(!buffer_ok(19, 100, 2_000));
        assert!(buffer_ok(0, 0, 2_000));
        // 지분 1개당 보유량
        assert!(per_share_not_lower(100, 10, 90, 9));
        assert!(!per_share_not_lower(100, 10, 89, 9));
        assert!(per_share_not_lower(100, 10, 0, 0));
    }
}

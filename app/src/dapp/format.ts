import { VALUE_DECIMALS, prettyUnits } from "../lib/staple";

/**
 * 화면에 크게 쓰는 금액(USD). 소수 둘째 자리로 반올림(반올림 자리 5는 올림)해 보여 준다.
 * 계산에는 쓰지 않는다. 정확한 값은 title이나 ⓘ 설명에 prettyUnits로 따로 둔다.
 */
export function money(value: bigint, decimals = VALUE_DECIMALS): string {
  if (decimals <= 2) return prettyUnits(value, decimals, 2);
  const step = 10n ** BigInt(decimals - 2);
  const negative = value < 0n;
  const size = negative ? -value : value;
  const rounded = ((size + step / 2n) / step) * step;
  return (negative ? "-" : "") + prettyUnits(rounded, decimals, 2);
}

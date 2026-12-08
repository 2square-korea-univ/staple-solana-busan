import { formatUnits, prettyUnits } from "../lib/staple";

/**
 * 화면에 보이는 수: 소수 `places`자리에서 잘라 낸다(0 쪽으로 내림).
 * 금고가 NAV와 지분을 내림으로 계산하므로, 보이는 값이 장부보다 크게 읽히지 않게 같은 방향을 쓴다.
 * 자른 값은 표시용일 뿐이다. 정확한 값은 exact()로 title에 남긴다.
 */
export function fixed(value: bigint, decimals: number, places = 2): string {
  if (decimals <= places) return prettyUnits(value, decimals, places);
  const step = 10n ** BigInt(decimals - places);
  return prettyUnits((value / step) * step, decimals, places);
}

/** 자르지 않은 정확한 값(끝의 0만 지움). 숫자 위에 올리면 보이는 title용. */
export function exact(value: bigint, decimals: number): string {
  const text = formatUnits(value, decimals);
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

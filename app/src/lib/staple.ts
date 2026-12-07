// 프로그램과 같은 계산과 PDA 주소. 저장소 루트의 client/staple.ts를 앱용으로 옮긴 것이다.
// 루트 쪽은 target/types(빌드 산출물)를 읽어서 새로 클론한 앱에서는 쓸 수 없다.
//
// 금액은 모두 정수(bigint)다.
//   가격: 토큰 1개의 USD 값 × 10^8
//   가치·NAV: USD × 10^6
//   지분: 10^6 최소 단위

import { PublicKey } from "@solana/web3.js";

export const PRICE_DECIMALS = 8;
export const VALUE_DECIMALS = 6;
export const SHARE_DECIMALS = 6;
export const DEAD_SHARES = 1_000n;
export const BPS_DENOMINATOR = 10_000n;
export const MAX_ASSETS = 8;

/** 화면이 쓰는 슬롯 모양. 온체인 `AssetSlot`을 bigint로 바꾼 것. */
export type Slot = {
  mint: PublicKey;
  reserve: PublicKey;
  price: bigint;
  priceUpdatedAt: number;
  depositCap: bigint;
  balance: bigint;
  maxWeightBps: number;
  decimals: number;
  depositsEnabled: boolean;
  isRwa: boolean;
};

export type VaultState = {
  address: PublicKey;
  admin: PublicKey;
  shareMint: PublicKey;
  totalShares: bigint;
  maxPriceAgeSecs: number;
  assets: Slot[];
};

const enc = new TextEncoder();

export function vaultPda(programId: PublicKey, admin: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("vault"), admin.toBytes()], programId)[0];
}

export function shareMintPda(programId: PublicKey, vault: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("share_mint"), vault.toBytes()], programId)[0];
}

export function reservePda(programId: PublicKey, vault: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [enc.encode("reserve"), vault.toBytes(), mint.toBytes()],
    programId,
  )[0];
}

/** 시연용 모의 토큰 faucet PDA. 이 주소가 모의 토큰 mint의 발행 권한을 가진다. */
export function faucetPda(programId: PublicKey, vault: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("faucet"), vault.toBytes(), mint.toBytes()], programId)[0];
}

/** faucet 수령 기록 PDA. 계정이 있으면 그 지갑은 이미 받았다. */
export function faucetClaimPda(programId: PublicKey, faucet: PublicKey, user: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("faucet_claim"), faucet.toBytes(), user.toBytes()], programId)[0];
}

function divide(numerator: bigint, denominator: bigint, roundUp: boolean): bigint {
  const quotient = numerator / denominator;
  return roundUp && numerator % denominator !== 0n ? quotient + 1n : quotient;
}

/** `math::asset_value`. 자산 수량의 USD 가치(× 10^6). */
export function assetValue(amount: bigint, price: bigint, decimals: number, roundUp = false): bigint {
  const denominator = 10n ** BigInt(decimals + PRICE_DECIMALS - VALUE_DECIMALS);
  return divide(amount * price, denominator, roundUp);
}

/** `Vault::nav`. 슬롯마다 반올림한 뒤 더한다. */
export function navOf(vault: VaultState, roundUp = false): bigint {
  return vault.assets.reduce(
    (sum, slot) => sum + assetValue(slot.balance, slot.price, slot.decimals, roundUp),
    0n,
  );
}

/** `math::share_price`. STAPLE 1개의 USD 값 × 10^6, 내림. 지분이 없으면 1 USD. */
export function sharePrice(navUsd: bigint, totalShares: bigint): bigint {
  if (totalShares === 0n) return 10n ** BigInt(VALUE_DECIMALS);
  return (navUsd * 10n ** BigInt(SHARE_DECIMALS)) / totalShares;
}

/** `math::shares_for_deposit`. 예치자가 받을 지분. 0 이하면 프로그램이 거절한다. */
export function expectedShares(vault: VaultState, valueIn: bigint): bigint {
  if (vault.totalShares === 0n) return valueIn - DEAD_SHARES;
  const nav = navOf(vault, true);
  if (nav === 0n) return 0n;
  return (valueIn * vault.totalShares) / nav;
}

/** `math::redeem_amount`를 슬롯마다 적용한 값. */
export function expectedRedeem(vault: VaultState, shares: bigint): bigint[] {
  if (vault.totalShares === 0n) return vault.assets.map(() => 0n);
  return vault.assets.map((slot) => (slot.balance * shares) / vault.totalShares);
}

/**
 * 예치 뒤 이 자산의 비중(bps). 프로그램은 자산 가치를 올림, NAV를 내림으로 잡아 한도와 비교한다.
 * 화면은 예치 전에 한도에 걸릴지 미리 알려 주는 데만 쓴다. 판정은 프로그램이 한다.
 */
export function weightAfterDeposit(vault: VaultState, index: number, received: bigint): number {
  const assets = vault.assets.map((slot, i) =>
    i === index ? { ...slot, balance: slot.balance + received } : slot,
  );
  const after = { ...vault, assets };
  const nav = navOf(after, false);
  if (nav === 0n) return 0;
  const slot = assets[index];
  const value = assetValue(slot.balance, slot.price, slot.decimals, true);
  return Number((value * BPS_DENOMINATOR) / nav);
}

/** 정수 금액을 소수점 문자열로. 예: (1234567n, 6) → "1.234567" */
export function formatUnits(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = decimals > 0 ? "." + digits.slice(digits.length - decimals) : "";
  return (negative ? "-" : "") + whole + fraction;
}

/** 소수점 문자열을 정수 금액으로. 자릿수를 넘는 소수는 거절한다. */
export function parseUnits(text: string, decimals: number): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.trim().replace(/,/g, ""));
  if (!match) throw new Error(`숫자가 아니다: ${text}`);
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) throw new Error(`소수점 아래 ${decimals}자리까지만 넣을 수 있다`);
  return BigInt(match[1] + fraction.padEnd(decimals, "0"));
}

/** 천 단위 쉼표와 끝자리 0 정리. 최소 자릿수(minFraction)까지는 남긴다. */
export function prettyUnits(value: bigint, decimals: number, minFraction = 2): string {
  const [whole, fraction = ""] = formatUnits(value, decimals).split(".");
  const negative = whole.startsWith("-");
  const digits = negative ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  let trimmed = fraction.replace(/0+$/, "");
  if (trimmed.length < minFraction) trimmed = fraction.slice(0, Math.min(minFraction, fraction.length));
  return (negative ? "-" : "") + grouped + (trimmed ? "." + trimmed : "");
}

export const usd = (value: bigint) => prettyUnits(value, VALUE_DECIMALS, 2);
/** 소수 둘째 자리까지 내림. 어림값 표시용. */
export const usdRough = (value: bigint) => prettyUnits((value / 10_000n) * 10_000n, VALUE_DECIMALS, 2);
export const shares = (value: bigint) => prettyUnits(value, SHARE_DECIMALS, 2);
export const priceUsd = (price: bigint) => prettyUnits(price, PRICE_DECIMALS, 2);

export const short = (key: PublicKey | string, size = 4) => {
  const text = typeof key === "string" ? key : key.toBase58();
  return `${text.slice(0, size)}…${text.slice(-size)}`;
};

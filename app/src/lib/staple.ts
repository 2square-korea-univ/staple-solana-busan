// 프로그램과 같은 계산과 PDA 주소. 저장소 루트의 client/staple.ts를 앱용으로 옮긴 것이다.
// 루트 쪽은 target/types(빌드 산출물)를 읽어서 새로 클론한 앱에서는 쓸 수 없다.
//
// 금액은 모두 정수(bigint)다.
//   가격: 토큰 1개의 단위 자산 값 × 10^8 (단위 자산은 staple-usd·시연 금고가 USD, staple-sol이 SOL)
//   가치·NAV: 단위 자산 × 10^6
//   지분: 10^6 최소 단위
//   랜딩처 교환비: 영수증(몫) 1단위의 자산 수량 × 10^12

import { PublicKey } from "@solana/web3.js";

export const PRICE_DECIMALS = 8;
export const VALUE_DECIMALS = 6;
export const SHARE_DECIMALS = 6;
export const DEAD_SHARES = 1_000n;
export const BPS_DENOMINATOR = 10_000n;
export const MAX_ASSETS = 8;
export const RATE_SCALE = 1_000_000_000_000n;
export const SECONDS_PER_YEAR = 31_536_000n;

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

/** 랜딩처 종류. cToken형은 옮길 수 있는 영수증 토큰, 몫형은 랜딩처 장부의 몫이다. */
export type VenueKind = "ctoken" | "shares";

export type Venue = {
  kind: VenueKind;
  program: PublicKey;
  /** 이 랜딩처에 둔 가치 ÷ NAV의 상한(bps). */
  maxWeightBps: number;
  depositsEnabled: boolean;
  label: string;
};

/** 자산 하나를 랜딩처 하나에 둔 자리. 온체인 `Position`을 bigint로 바꾼 것. */
export type Position = {
  assetIndex: number;
  venueIndex: number;
  venueState: PublicKey;
  receipt: PublicKey;
  staging: PublicKey;
  /** 금고가 장부로 인정한 영수증(몫) 수. */
  units: bigint;
  /** 장부 교환비(10^12). 동기화가 올리기만 하고, 하락은 관리자 반영으로만 내려간다. */
  rate: bigint;
  rateUpdatedAt: number;
  /** 마지막 동기화 때 랜딩처의 가용 유동성(자산 최소 단위). */
  available: bigint;
  impaired: boolean;
  peakRate: bigint;
};

export type Numeraire = "usd" | "sol";

export type VaultState = {
  address: PublicKey;
  admin: PublicKey;
  shareMint: PublicKey;
  totalShares: bigint;
  maxPriceAgeSecs: number;
  assets: Slot[];
  /** 금고·지분 토큰 이름. 시연 금고는 "STAPLE"(이름 필드 없이 만든 옛 금고도 "STAPLE"로 읽는다). */
  name: string;
  numeraire: Numeraire;
  allocator: PublicKey;
  /** 자산마다 금고에 남길 버퍼 비율(bps). */
  bufferBps: number;
  maxRateAprBps: number;
  venues: Venue[];
  positions: Position[];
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

/** 랜딩처 권한 PDA. 그 랜딩처 CPI에 서명한다. */
export function venueAuthorityPda(programId: PublicKey, vault: PublicKey, venueIndex: number): PublicKey {
  return PublicKey.findProgramAddressSync(
    [enc.encode("venue_auth"), vault.toBytes(), Uint8Array.of(venueIndex)],
    programId,
  )[0];
}

/** 포지션 중간 토큰 계정 PDA. */
export function stagingPda(programId: PublicKey, vault: PublicKey, venueState: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("stage"), vault.toBytes(), venueState.toBytes()], programId)[0];
}

/** cToken형 포지션의 영수증 토큰 계정 PDA. */
export function receiptPda(programId: PublicKey, vault: PublicKey, venueState: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("receipt"), vault.toBytes(), venueState.toBytes()], programId)[0];
}

/** 16바이트 이름 필드(UTF-8, 남는 자리 0)를 문자열로. */
export function nameOf(bytes: number[]): string {
  return new TextDecoder().decode(Uint8Array.from(bytes.filter((byte) => byte !== 0)));
}

function divide(numerator: bigint, denominator: bigint, roundUp: boolean): bigint {
  const quotient = numerator / denominator;
  return roundUp && numerator % denominator !== 0n ? quotient + 1n : quotient;
}

/** `math::asset_value`. 자산 수량의 단위 자산 가치(× 10^6). */
export function assetValue(amount: bigint, price: bigint, decimals: number, roundUp = false): bigint {
  const denominator = 10n ** BigInt(decimals + PRICE_DECIMALS - VALUE_DECIMALS);
  return divide(amount * price, denominator, roundUp);
}

/** `math::units_value`. 영수증 `units`의 자산 수량(교환비 `rate`로). */
export function unitsValue(units: bigint, rate: bigint, roundUp = false): bigint {
  return divide(units * rate, RATE_SCALE, roundUp);
}

/** `math::rate_from`. 랜딩처 장부(총 유동성, 영수증 총량)의 교환비, 내림. 영수증이 없으면 1.0. */
export function rateFrom(total: bigint, supply: bigint): bigint {
  return supply === 0n ? RATE_SCALE : (total * RATE_SCALE) / supply;
}

/** `math::guard_rate`. 교환비 상승을 연 `aprBps` 속도로 묶는다. 하락은 그대로. */
export function guardRate(oldRate: bigint, newRate: bigint, elapsedSecs: bigint, aprBps: bigint): bigint {
  if (newRate <= oldRate) return newRate;
  const elapsed = elapsedSecs < 0n ? 0n : elapsedSecs > SECONDS_PER_YEAR ? SECONDS_PER_YEAR : elapsedSecs;
  const allowed = oldRate + (oldRate * aprBps * elapsed) / (BPS_DENOMINATOR * SECONDS_PER_YEAR);
  return newRate < allowed ? newRate : allowed;
}

/**
 * `Vault::holding_at`. 자산 `index`의 보유량 = 버퍼 + 손상 표시 없는 포지션 평가액.
 * 포지션 `i`는 `rates[i]`(없으면 장부 교환비)로 잰다. 포지션이 없는 금고는 장부 수량 그대로다.
 */
export function holdingOf(vault: VaultState, index: number, roundUp = false, rates: bigint[] = []): bigint {
  let total = vault.assets[index].balance;
  vault.positions.forEach((position, i) => {
    if (position.assetIndex !== index || position.impaired) return;
    total += unitsValue(position.units, rates[i] ?? position.rate, roundUp);
  });
  return total;
}

/** `Vault::nav_at`. 자산마다 보유량 × 가격을 반올림한 뒤 더한다. */
export function navOf(vault: VaultState, roundUp = false, rates: bigint[] = []): bigint {
  return vault.assets.reduce(
    (sum, slot, index) => sum + assetValue(holdingOf(vault, index, roundUp, rates), slot.price, slot.decimals, roundUp),
    0n,
  );
}

/** `venues::venue_value`. 랜딩처 `venueIndex`에 둔 가치(장부 교환비). 손상 표시된 포지션은 0. */
export function venueValue(vault: VaultState, venueIndex: number, roundUp = false): bigint {
  return vault.positions.reduce((sum, position) => {
    if (position.venueIndex !== venueIndex || position.impaired) return sum;
    const slot = vault.assets[position.assetIndex];
    return sum + assetValue(unitsValue(position.units, position.rate, roundUp), slot.price, slot.decimals, roundUp);
  }, 0n);
}

/** `math::share_price`. 지분 토큰 1개의 단위 자산 값 × 10^6, 내림. 지분이 없으면 1. */
export function sharePrice(navUsd: bigint, totalShares: bigint): bigint {
  if (totalShares === 0n) return 10n ** BigInt(VALUE_DECIMALS);
  return (navUsd * 10n ** BigInt(SHARE_DECIMALS)) / totalShares;
}

/**
 * `math::shares_for_deposit`. 예치자가 받을 지분. 0 이하면 프로그램이 거절한다.
 * 바스켓은 예치 명령이 랜딩처 지금 교환비(`rates`)로 NAV를 올림해 잰다.
 */
export function expectedShares(vault: VaultState, valueIn: bigint, rates: bigint[] = []): bigint {
  if (vault.totalShares === 0n) return valueIn - DEAD_SHARES;
  const nav = navOf(vault, true, rates);
  if (nav === 0n) return 0n;
  return (valueIn * vault.totalShares) / nav;
}

/** 버퍼만으로 상환할 때 자산마다 받을 양. 랜딩처가 있는 금고는 baskets.ts의 `planRedeem`을 쓴다. */
export function expectedRedeem(vault: VaultState, shares: bigint): bigint[] {
  if (vault.totalShares === 0n) return vault.assets.map(() => 0n);
  return vault.assets.map((_, index) => (holdingOf(vault, index) * shares) / vault.totalShares);
}

/**
 * 예치 뒤 이 자산의 비중(bps). 프로그램은 자산 가치를 올림, NAV를 내림으로 잡아 한도와 비교한다.
 * 화면은 예치 전에 한도에 걸릴지 미리 알려 주는 데만 쓴다. 판정은 프로그램이 한다.
 */
export function weightAfterDeposit(vault: VaultState, index: number, received: bigint, rates: bigint[] = []): number {
  const assets = vault.assets.map((slot, i) =>
    i === index ? { ...slot, balance: slot.balance + received } : slot,
  );
  const after = { ...vault, assets };
  const nav = navOf(after, false, rates);
  if (nav === 0n) return 0;
  const slot = assets[index];
  const value = assetValue(holdingOf(after, index, true, rates), slot.price, slot.decimals, true);
  return Number((value * BPS_DENOMINATOR) / nav);
}

/** 비중(bps). NAV가 0이면 0. */
export function weightBps(value: bigint, nav: bigint): number {
  return nav > 0n ? Number((value * BPS_DENOMINATOR) / nav) : 0;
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
/** 금고 단위 자산 이름. NAV와 가격 표시에 붙인다. */
export const unitOf = (vault: Pick<VaultState, "numeraire">) => (vault.numeraire === "sol" ? "SOL" : "USD");
/** 지분 토큰 이름. 바스켓은 금고 이름(staple-usd 등), 시연 금고는 STAPLE. */
export const shareName = (vault: Pick<VaultState, "name">) => vault.name || "STAPLE";
/** 교환비 표시. 예: 1_020_000_000_000n → "1.0200" */
export const rateText = (rate: bigint) => prettyUnits(rate / 100_000_000n, 4, 4);
/** 소수 둘째 자리까지 내림. 어림값 표시용. */
export const usdRough = (value: bigint) => prettyUnits((value / 10_000n) * 10_000n, VALUE_DECIMALS, 2);
export const shares = (value: bigint) => prettyUnits(value, SHARE_DECIMALS, 2);
export const priceUsd = (price: bigint) => prettyUnits(price, PRICE_DECIMALS, 2);

export const short = (key: PublicKey | string, size = 4) => {
  const text = typeof key === "string" ? key : key.toBase58();
  return `${text.slice(0, size)}…${text.slice(-size)}`;
};

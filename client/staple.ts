// STAPLE 금고 클라이언트 헬퍼. 테스트와 시연 스크립트가 함께 쓴다.
//
// 금액은 모두 정수(bigint)로 다룬다. 단위는 프로그램과 같다.
//   가격: 토큰 1개의 USD 값 × 10^8
//   가치·NAV: USD × 10^6
//   지분: 10^6 최소 단위

import { BN, Program } from "@anchor-lang/core";
import { AccountMeta, Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { StapleVault } from "../target/types/staple_vault";

export const PRICE_DECIMALS = 8;
export const VALUE_DECIMALS = 6;
export const SHARE_DECIMALS = 6;
export const DEAD_SHARES = 1_000n;
export const BPS_DENOMINATOR = 10_000n;

export type VaultAccount = Awaited<
  ReturnType<Program<StapleVault>["account"]["vault"]["fetch"]>
>;

export function vaultPda(programId: PublicKey, admin: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), admin.toBuffer()],
    programId
  )[0];
}

export function shareMintPda(
  programId: PublicKey,
  vault: PublicKey
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("share_mint"), vault.toBuffer()],
    programId
  )[0];
}

export function reservePda(
  programId: PublicKey,
  vault: PublicKey,
  mint: PublicKey
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("reserve"), vault.toBuffer(), mint.toBuffer()],
    programId
  )[0];
}

/** 시연용 모의 토큰 faucet PDA. 이 주소가 모의 토큰 mint의 발행 권한을 가진다. */
export function faucetPda(
  programId: PublicKey,
  vault: PublicKey,
  mint: PublicKey
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("faucet"), vault.toBuffer(), mint.toBuffer()],
    programId
  )[0];
}

/** faucet 수령 기록 PDA. 계정이 있으면 그 지갑은 이미 받았다. */
export function faucetClaimPda(
  programId: PublicKey,
  faucet: PublicKey,
  user: PublicKey
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("faucet_claim"), faucet.toBuffer(), user.toBuffer()],
    programId
  )[0];
}

export const big = (value: BN | bigint | number): bigint =>
  typeof value === "bigint" ? value : BigInt(value.toString());

export const bn = (value: bigint | number): BN => new BN(value.toString());

function divide(
  numerator: bigint,
  denominator: bigint,
  roundUp: boolean
): bigint {
  const quotient = numerator / denominator;
  return roundUp && numerator % denominator !== 0n ? quotient + 1n : quotient;
}

/** 프로그램의 `math::asset_value`와 같은 계산. */
export function assetValue(
  amount: bigint,
  price: bigint,
  decimals: number,
  roundUp = false
): bigint {
  const denominator = 10n ** BigInt(decimals + PRICE_DECIMALS - VALUE_DECIMALS);
  return divide(amount * price, denominator, roundUp);
}

/** 프로그램의 `Vault::nav`와 같은 계산. */
export function navOf(vault: VaultAccount, roundUp = false): bigint {
  return vault.assets.reduce(
    (sum, slot) =>
      sum +
      assetValue(big(slot.balance), big(slot.price), slot.decimals, roundUp),
    0n
  );
}

/** 프로그램의 `math::shares_for_deposit`와 같은 계산. 예치자가 받을 지분을 돌려준다. */
export function expectedShares(vault: VaultAccount, valueIn: bigint): bigint {
  const totalShares = big(vault.totalShares);
  if (totalShares === 0n) {
    return valueIn - DEAD_SHARES;
  }
  return (valueIn * totalShares) / navOf(vault, true);
}

/** 프로그램의 `math::redeem_amount`를 슬롯마다 적용한 값. */
export function expectedRedeem(vault: VaultAccount, shares: bigint): bigint[] {
  const totalShares = big(vault.totalShares);
  return vault.assets.map((slot) => (big(slot.balance) * shares) / totalShares);
}

/**
 * `redeem`의 remaining accounts. 슬롯 순서대로 [mint, 보관 계정, 받는 계정].
 * 받는 계정은 `owner`의 연결 토큰 계정(ATA)이다. 미리 만들어 두어야 한다.
 */
export async function redeemAccounts(
  connection: Connection,
  vault: VaultAccount,
  owner: PublicKey
): Promise<AccountMeta[]> {
  const mints = vault.assets.map((slot) => slot.mint);
  const infos = await connection.getMultipleAccountsInfo(mints);
  return vault.assets.flatMap((slot, index) => {
    const info = infos[index];
    if (!info) {
      throw new Error(`mint account not found: ${slot.mint.toBase58()}`);
    }
    const recipient = getAssociatedTokenAddressSync(
      slot.mint,
      owner,
      true,
      info.owner
    );
    return [
      { pubkey: slot.mint, isSigner: false, isWritable: false },
      { pubkey: slot.reserve, isSigner: false, isWritable: true },
      { pubkey: recipient, isSigner: false, isWritable: true },
    ];
  });
}

/** 정수 금액을 소수점 문자열로. 예: (1234567n, 6) → "1.234567" */
export function formatUnits(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value)
    .toString()
    .padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction =
    decimals > 0 ? "." + digits.slice(digits.length - decimals) : "";
  return (negative ? "-" : "") + whole + fraction;
}

/** 소수점 문자열을 정수 금액으로. 자릿수를 넘는 소수는 거절한다. 예: ("1.5", 6) → 1500000n */
export function parseUnits(text: string, decimals: number): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) {
    throw new Error(`not a decimal number: ${text}`);
  }
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) {
    throw new Error(`${text} has more than ${decimals} decimal places`);
  }
  return BigInt(match[1] + fraction.padEnd(decimals, "0"));
}

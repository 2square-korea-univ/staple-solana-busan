// 바스켓(staple-usd, staple-sol): 랜딩처 장부 읽기, 상환 계획, 랜딩처 leg가 붙는 상환(v0 트랜잭션),
// 로컬 데모 바스켓 만들기. 화면과 로컬 검증 스크립트(scripts/e2e-baskets.ts)가 함께 쓴다.
// 브라우저 저장소나 React에 기대지 않는다.
//
// 상환 계획(`planRedeem`)은 programs/staple_vault/src/redeem.rs를 그대로 옮긴 순수 함수다.
// 화면이 보여 주는 "버퍼에서 / 랜딩처에서 꺼냄 / 영수증 토큰으로"와 실제로 보내는 leg, 최소 수령량이
// 모두 이 함수 하나에서 나온다. 판정은 프로그램이 한다. 계획이 틀리면 보내도 프로그램이 거절한다.

import { AnchorProvider, Program } from "@anchor-lang/core";
import {
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  AccountMeta,
  AddressLookupTableAccount,
  AddressLookupTableProgram,
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import ctokenIdl from "../idl/mock_ctoken_lending.json";
import shareIdl from "../idl/mock_share_lending.json";
import type { MockCtokenLending } from "../idl/mock_ctoken_lending";
import type { MockShareLending } from "../idl/mock_share_lending";
import {
  BPS_DENOMINATOR,
  PRICE_DECIMALS,
  RATE_SCALE,
  type Numeraire,
  type VaultState,
  formatUnits,
  guardRate,
  holdingOf,
  parseUnits,
  prettyUnits,
  rateFrom,
  receiptPda,
  reservePda,
  stagingPda,
  vaultPda,
  venueAuthorityPda,
} from "./staple";
import {
  type MintInfo,
  type MockAsset,
  type SignerWallet,
  type StapleProgram,
  airdrop,
  bn,
  createMockMint,
  deposit,
  fetchVault,
  keypairWallet,
  makeProgram,
  readOnlyWallet,
  venueStateMetas,
} from "./vault";

export type VenuePrograms = {
  ctoken: Program<MockCtokenLending>;
  shares: Program<MockShareLending>;
};

export const CTOKEN_PROGRAM_ID = new PublicKey(ctokenIdl.address);
export const SHARE_PROGRAM_ID = new PublicKey(shareIdl.address);

export function makeVenuePrograms(connection: Connection, wallet: SignerWallet): VenuePrograms {
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed", preflightCommitment: "confirmed" });
  return {
    ctoken: new Program<MockCtokenLending>(ctokenIdl as MockCtokenLending, provider),
    shares: new Program<MockShareLending>(shareIdl as MockShareLending, provider),
  };
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const satSub = (a: bigint, b: bigint) => (a > b ? a - b : 0n);
const ceilDiv = (numerator: bigint, denominator: bigint) =>
  numerator / denominator + (numerator % denominator === 0n ? 0n : 1n);
const U64_MAX = (1n << 64n) - 1n;

// ------------------------------------------------------------------ 랜딩처 장부

/** 포지션 하나의 랜딩처 장부(모의 랜딩처의 상태 계정에서 읽은 값). */
export type VenueBook = {
  /** 총 유동성 = 가용 + 대출(자산 최소 단위). */
  total: bigint;
  /** 영수증(몫) 총량. */
  supply: bigint;
  /** 지금 출금할 수 있는 유동성. */
  available: bigint;
  borrowed: bigint;
  /** 랜딩처 유동성 토큰 계정. */
  liquidity: PublicKey;
  /** cToken형은 영수증 mint. 몫형은 자리만 채우려고 상태 계정을 넣는다(프로그램이 읽지 않는다). */
  receiptMint: PublicKey;
  operator: PublicKey;
};

/** 포지션 순서대로 랜딩처 장부를 읽는다. 계정이 없으면 오류를 낸다. */
export async function fetchVenueBooks(connection: Connection, vault: VaultState): Promise<VenueBook[]> {
  if (vault.positions.length === 0) return [];
  const programs = makeVenuePrograms(connection, readOnlyWallet);
  const infos = await connection.getMultipleAccountsInfo(
    vault.positions.map((position) => position.venueState),
    "confirmed",
  );
  return vault.positions.map((position, index) => {
    const info = infos[index];
    if (!info) throw new Error(`랜딩처 상태 계정이 없다: ${position.venueState.toBase58()}`);
    const kind = vault.venues[position.venueIndex].kind;
    if (kind === "ctoken") {
      const reserve = programs.ctoken.coder.accounts.decode("reserve", info.data);
      const available = BigInt(reserve.available.toString());
      const borrowed = BigInt(reserve.borrowed.toString());
      return {
        total: available + borrowed,
        supply: BigInt(reserve.collateralSupply.toString()),
        available,
        borrowed,
        liquidity: reserve.liquiditySupply,
        receiptMint: reserve.collateralMint,
        operator: reserve.operator,
      };
    }
    const bank = programs.shares.coder.accounts.decode("bank", info.data);
    const available = BigInt(bank.available.toString());
    const borrowed = BigInt(bank.borrowed.toString());
    return {
      total: available + borrowed,
      supply: BigInt(bank.totalShares.toString()),
      available,
      borrowed,
      liquidity: bank.liquidityVault,
      receiptMint: position.venueState,
      operator: bank.operator,
    };
  });
}

/** 랜딩처 사용률(bps) = 대출 ÷ 총 유동성. */
export function utilizationBps(book: VenueBook): number {
  return book.total > 0n ? Number((book.borrowed * BPS_DENOMINATOR) / book.total) : 0;
}

/**
 * `venues::sync_all`이 돌려주는 값: 포지션마다 랜딩처 지금 교환비. 손상 표시된 포지션은 장부 교환비.
 * 예치 명령은 이 교환비로 NAV를 올림해 지분을 계산한다.
 */
export function liveRates(vault: VaultState, books: VenueBook[]): bigint[] {
  return vault.positions.map((position, index) =>
    position.impaired ? position.rate : rateFrom(books[index].total, books[index].supply),
  );
}

/** `venues::sync_position`을 적용한 뒤의 장부 교환비와 최고값. `now`는 체인 시각(초). */
export function syncedRates(vault: VaultState, books: VenueBook[], now: number) {
  const live = liveRates(vault, books);
  const rates: bigint[] = [];
  const peaks: bigint[] = [];
  vault.positions.forEach((position, index) => {
    if (position.impaired) {
      rates.push(position.rate);
      peaks.push(position.peakRate);
      return;
    }
    const venueRate = live[index];
    if (position.units === 0n) {
      rates.push(venueRate);
      peaks.push(venueRate);
      return;
    }
    const guarded = guardRate(
      position.rate,
      venueRate,
      BigInt(now - position.rateUpdatedAt),
      BigInt(vault.maxRateAprBps),
    );
    rates.push(max(guarded, position.rate));
    peaks.push(max(position.peakRate, venueRate));
  });
  return { live, rates, peaks };
}

// ------------------------------------------------------------------ 상환 계획

/** leg 하나(포지션 하나)에서 일어나는 일. 금액은 모두 그 자산의 최소 단위다. */
export type LegPlan = {
  position: number;
  /** 랜딩처에서 꺼내 버퍼로 옮긴 영수증 수와 받은 자산. */
  withdrawUnits: bigint;
  withdrawAmount: bigint;
  /** 출금 반올림 비용(장부 감소 − 받은 양). 상환자 몫에서 빠진다. */
  withdrawCost: bigint;
  /** 상환자에게 영수증으로 넘긴 수와, 몫에서 뺀 양(영수증 가치와 장부 감소 중 큰 쪽). */
  inKindUnits: bigint;
  inKindSettled: bigint;
  /** 넘긴 영수증의 랜딩처 지금 가치(내림). 대출이 갚아지면 이만큼 바꿀 수 있다. */
  inKindWorth: bigint;
};

export type RedeemBlock =
  | { code: "ZeroAmount" }
  | { code: "TooManyShares" }
  | { code: "NothingToRedeem" }
  /** 버퍼, 랜딩처 출금, 영수증을 다 써도 이 자산 몫이 모자란다. */
  | { code: "InsufficientLiquidity"; asset: number; short: bigint }
  /** 랜딩처 교환비가 최고값보다 낮아 관리자가 손실을 반영하기 전까지 이 처를 쓸 수 없다. */
  | { code: "VenueRateFell"; asset: number; position: number };

export type RedeemPlan = {
  shares: bigint;
  /** 자산마다 처음 몫. 포지션은 min(장부 교환비, 랜딩처 지금 교환비)로 잰다. */
  owed: bigint[];
  /** 자산마다 토큰으로 받는 양(버퍼에서 나간다). */
  cash: bigint[];
  /** 자산마다 영수증으로 받는 몫(자산 수량 기준). */
  inKind: bigint[];
  /** 자산마다 원래 버퍼에서 나간 양과, 랜딩처에서 꺼내 버퍼를 거쳐 나간 양. */
  fromBuffer: bigint[];
  fromVenues: bigint[];
  /** 보낼 leg. 순서대로 처리된다. */
  legs: LegPlan[];
  block: RedeemBlock | null;
};

/** 자산 몫이 버퍼에 이만큼 가까우면 leg를 미리 붙인다(체인 시각 차이로 몫이 조금 커져도 거절되지 않게). */
const LEG_MARGIN_BPS = 50n;

/**
 * `redeem_core`와 `settle_leg`를 그대로 따라 한 상환 계획. `books`는 지금 랜딩처 장부, `now`는 체인 시각.
 *
 * leg 순서: 자산마다 버퍼 몫이 모자라는(또는 거의 모자라는) 자산의 포지션만, 몫형을 먼저(현금만 낸다),
 * 그다음 cToken형을 가용 유동성이 많은 순서로 붙인다. cToken형 leg는 현금으로 못 낸 나머지를 그
 * 자리에서 영수증으로 넘기므로, 현금을 낼 수 있는 처를 앞에 둔다.
 */
export function planRedeem(vault: VaultState, books: VenueBook[], shares: bigint, now: number): RedeemPlan {
  const count = vault.assets.length;
  const zeros = () => vault.assets.map(() => 0n);
  const empty = (block: RedeemBlock): RedeemPlan => ({
    shares,
    owed: zeros(),
    cash: zeros(),
    inKind: zeros(),
    fromBuffer: zeros(),
    fromVenues: zeros(),
    legs: [],
    block,
  });
  if (shares <= 0n) return empty({ code: "ZeroAmount" });
  if (shares > vault.totalShares) return empty({ code: "TooManyShares" });

  const { live, rates, peaks } = syncedRates(vault, books, now);
  const payRates = rates.map((rate, index) => min(rate, live[index]));
  const synced: VaultState = {
    ...vault,
    positions: vault.positions.map((position, index) => ({ ...position, rate: rates[index], peakRate: peaks[index] })),
  };
  const owed = vault.assets.map((_, index) => (holdingOf(synced, index, false, payRates) * shares) / vault.totalShares);
  const start = [...owed];
  if (owed.every((amount) => amount === 0n)) return empty({ code: "NothingToRedeem" });

  const balance = vault.assets.map((slot) => slot.balance);
  const startBalance = [...balance];
  const inKind = zeros();
  const dust = zeros();
  const units = synced.positions.map((position) => position.units);
  const book = books.map((entry) => ({ ...entry }));
  const legs: LegPlan[] = [];

  for (let asset = 0; asset < count; asset += 1) {
    const needsLegs = owed[asset] * (BPS_DENOMINATOR + LEG_MARGIN_BPS) > balance[asset] * BPS_DENOMINATOR;
    if (!needsLegs) continue;
    const candidates = synced.positions
      .map((position, index) => ({ position, index }))
      .filter(({ position, index }) => position.assetIndex === asset && !position.impaired && units[index] > 0n)
      .sort((a, b) => {
        const kindA = vault.venues[a.position.venueIndex].kind;
        const kindB = vault.venues[b.position.venueIndex].kind;
        if (kindA !== kindB) return kindA === "shares" ? -1 : 1;
        const [left, right] = [book[a.index].available, book[b.index].available];
        return left === right ? 0 : right > left ? 1 : -1;
      });
    for (const { position, index } of candidates) {
      const leg: LegPlan = {
        position: index,
        withdrawUnits: 0n,
        withdrawAmount: 0n,
        withdrawCost: 0n,
        inKindUnits: 0n,
        inKindSettled: 0n,
        inKindWorth: 0n,
      };
      const kind = vault.venues[position.venueIndex].kind;
      const rate = rates[index];
      const entry = book[index];

      let shortfall = satSub(owed[asset], balance[asset]);
      if (shortfall > 0n && units[index] > 0n) {
        if (rateFrom(entry.total, entry.supply) < peaks[index]) {
          return { ...empty({ code: "VenueRateFell", asset, position: index }), owed: start };
        }
        const need = entry.total === 0n ? U64_MAX : ceilDiv(shortfall * entry.supply, entry.total);
        const liquid = entry.total === 0n ? 0n : (entry.available * entry.supply) / entry.total;
        const take = min(min(need, liquid), units[index]);
        if (take > 0n) {
          const drop = ceilDiv(take * rate, RATE_SCALE);
          const credited = (take * entry.total) / entry.supply;
          units[index] -= take;
          balance[asset] += credited;
          owed[asset] = satSub(owed[asset], satSub(drop, credited));
          entry.total -= credited;
          entry.supply -= take;
          entry.available -= credited;
          leg.withdrawUnits = take;
          leg.withdrawAmount = credited;
          leg.withdrawCost = satSub(drop, credited);
        }
      }

      shortfall = satSub(owed[asset], balance[asset]);
      if (shortfall > 0n && kind === "ctoken" && units[index] > 0n) {
        if (rateFrom(entry.total, entry.supply) < peaks[index]) {
          return { ...empty({ code: "VenueRateFell", asset, position: index }), owed: start };
        }
        const give = min(entry.total === 0n ? 0n : (shortfall * entry.supply) / entry.total, units[index]);
        if (give > 0n) {
          const drop = ceilDiv(give * rate, RATE_SCALE);
          const worth = (give * entry.total) / entry.supply;
          const settled = max(worth, drop);
          units[index] -= give;
          owed[asset] -= settled;
          inKind[asset] += settled;
          leg.inKindUnits = give;
          leg.inKindSettled = settled;
          leg.inKindWorth = worth;
        }
        const oneUnit = ceilDiv(entry.total, entry.supply);
        dust[asset] = max(dust[asset], 2n * oneUnit + 1n);
      }
      legs.push(leg);
      if (owed[asset] <= balance[asset]) break;
    }
  }

  const cash = zeros();
  for (let asset = 0; asset < count; asset += 1) {
    if (owed[asset] > balance[asset]) {
      const short = owed[asset] - balance[asset];
      if (short > dust[asset]) {
        return { ...empty({ code: "InsufficientLiquidity", asset, short }), owed: start, legs };
      }
      cash[asset] = balance[asset];
    } else {
      cash[asset] = owed[asset];
    }
  }
  const fromBuffer = cash.map((amount, asset) => min(amount, startBalance[asset]));
  const fromVenues = cash.map((amount, asset) => amount - fromBuffer[asset]);
  return { shares, owed: start, cash, inKind, fromBuffer, fromVenues, legs, block: null };
}

/** 지금 상환할 수 있는 최대 지분(`upTo` 이하). 계획이 통과하는 가장 큰 값을 이분 탐색으로 찾는다. */
export function maxRedeemable(vault: VaultState, books: VenueBook[], upTo: bigint, now: number): bigint {
  const ok = (shares: bigint) => planRedeem(vault, books, shares, now).block === null;
  if (upTo <= 0n) return 0n;
  if (ok(upTo)) return upTo;
  let low = 0n;
  let high = upTo;
  while (high - low > 1n) {
    const middle = (low + high) / 2n;
    if (ok(middle)) low = middle;
    else high = middle;
  }
  return low;
}

/** 자산마다 최소 수령량(토큰 + 영수증 몫)의 99.5%. 그사이 랜딩처가 조금 움직여도 거절되지 않게. */
export function minimumsOf(plan: RedeemPlan): bigint[] {
  return plan.cash.map((amount, asset) => ((amount + plan.inKind[asset]) * 995n) / 1000n);
}

// ------------------------------------------------------------------ 주소 조회 테이블과 상환

/** 바스켓 상환에 늘 쓰는 주소들. 이 표로 v0 트랜잭션의 계정을 1바이트 색인으로 줄인다. */
export function basketTableAddresses(programId: PublicKey, vault: VaultState, books: VenueBook[]): PublicKey[] {
  const addresses = [
    programId,
    CTOKEN_PROGRAM_ID,
    SHARE_PROGRAM_ID,
    TOKEN_PROGRAM_ID,
    TOKEN_2022_PROGRAM_ID,
    SystemProgram.programId,
    vault.address,
    vault.shareMint,
    ...vault.assets.flatMap((slot) => [slot.mint, slot.reserve]),
    ...vault.positions.flatMap((position, index) => [
      position.venueState,
      books[index].liquidity,
      books[index].receiptMint,
      position.receipt,
      position.staging,
      venueAuthorityPda(programId, vault.address, position.venueIndex),
    ]),
  ];
  return [...new Map(addresses.map((address) => [address.toBase58(), address])).values()];
}

const missingFrom = (table: AddressLookupTableAccount, addresses: PublicKey[]) => {
  const known = new Set(table.state.addresses.map((address) => address.toBase58()));
  return addresses.filter((address) => !known.has(address.toBase58()));
};

/**
 * 금고 주소가 든 주소 조회 테이블을 찾는다. 바스켓을 만든 관리자나 `alsoAuthority`(상환자)가 만든 것만 본다.
 * 필요한 주소가 모두 든 표를 고르고, 없으면 null.
 */
export async function findBasketTable(
  connection: Connection,
  vault: VaultState,
  needed: PublicKey[],
  alsoAuthority?: PublicKey,
): Promise<AddressLookupTableAccount | null> {
  const authorities = [vault.admin, ...(alsoAuthority && !alsoAuthority.equals(vault.admin) ? [alsoAuthority] : [])];
  for (const authority of authorities) {
    // 표 계정 배치: 종류 u32, 비활성 슬롯 u64, 마지막 확장 슬롯 u64, 시작 색인 u8, 권한 Option 태그 u8, 권한 pubkey.
    const accounts = await connection.getProgramAccounts(AddressLookupTableProgram.programId, {
      commitment: "confirmed",
      filters: [{ memcmp: { offset: 22, bytes: authority.toBase58() } }],
    });
    for (const { pubkey, account } of accounts) {
      const table = new AddressLookupTableAccount({
        key: pubkey,
        state: AddressLookupTableAccount.deserialize(account.data),
      });
      if (table.isActive() && missingFrom(table, needed).length === 0) return table;
    }
  }
  return null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 주소 조회 테이블을 만들고 늘린다. 쓸 수 있게 되는(확장 다음 슬롯) 때까지 기다린다. */
export async function createLookupTable(provider: AnchorProvider, addresses: PublicKey[]): Promise<AddressLookupTableAccount> {
  const connection = provider.connection;
  const authority = provider.wallet.publicKey;
  // 표 주소는 최근 슬롯에서 나온다. 공개 RPC는 노드 여러 대가 나눠 받으므로, 슬롯을 알려 준 노드보다 뒤처진
  // 노드가 트랜잭션을 받으면 "is not a recent slot"으로 거절한다. 새 슬롯으로 몇 번 다시 만든다.
  let address: PublicKey | null = null;
  for (let attempt = 1; address === null; attempt += 1) {
    const recentSlot = await connection.getSlot("finalized");
    const [create, candidate] = AddressLookupTableProgram.createLookupTable({ authority, payer: authority, recentSlot });
    try {
      await provider.sendAndConfirm(new Transaction().add(create));
      address = candidate;
    } catch (error) {
      if (attempt >= 5 || !String(error).includes("is not a recent slot")) throw error;
      await sleep(2_000);
    }
  }
  // 주소 30개가 넘으면 한 트랜잭션(1232바이트)에 다 넣을 수 없어 20개씩 늘린다.
  for (let start = 0; start < addresses.length; start += 20) {
    const extend = AddressLookupTableProgram.extendLookupTable({
      payer: authority,
      authority,
      lookupTable: address,
      addresses: addresses.slice(start, start + 20),
    });
    await provider.sendAndConfirm(new Transaction().add(extend));
  }
  const extendedAt = await connection.getSlot("confirmed");
  while ((await connection.getSlot("confirmed")) <= extendedAt) await sleep(200);
  const table = (await connection.getAddressLookupTable(address, { commitment: "confirmed" })).value;
  if (!table) throw new Error("주소 조회 테이블을 읽지 못했다");
  return table;
}

/** 금고의 주소 조회 테이블. 없으면 연결한 지갑으로 만든다(서명 두세 번). */
export async function basketTable(program: StapleProgram, vault: VaultState, books: VenueBook[]) {
  const needed = basketTableAddresses(program.programId, vault, books);
  const found = await findBasketTable(program.provider.connection, vault, needed, program.provider.publicKey);
  return found ?? createLookupTable(program.provider as AnchorProvider, needed);
}

/** leg 하나의 계정 8개. 순서는 programs/staple_vault/src/constants.rs의 `LEG_ACCOUNTS`. */
function legMetas(programId: PublicKey, vault: VaultState, books: VenueBook[], index: number, user: PublicKey): AccountMeta[] {
  const position = vault.positions[index];
  const venue = vault.venues[position.venueIndex];
  const book = books[index];
  const userReceipt =
    venue.kind === "ctoken" ? getAssociatedTokenAddressSync(book.receiptMint, user, true, TOKEN_PROGRAM_ID) : position.venueState;
  const w = (pubkey: PublicKey): AccountMeta => ({ pubkey, isSigner: false, isWritable: true });
  return [
    { pubkey: venue.program, isSigner: false, isWritable: false },
    w(position.venueState),
    w(book.liquidity),
    w(book.receiptMint),
    w(position.receipt),
    w(position.staging),
    { pubkey: venueAuthorityPda(programId, vault.address, position.venueIndex), isSigner: false, isWritable: false },
    w(userReceipt),
  ];
}

/**
 * 바스켓 상환. 계획에 leg가 있으면 `redeem_with_venues`, 없으면 `redeem`(버퍼만)이다. 둘 다 포지션마다
 * 랜딩처 상태 계정을 넘긴다. 계정이 많아 주소 조회 테이블을 쓰는 v0 트랜잭션으로 보낸다.
 * 받는 토큰 계정과 cToken 영수증 계정이 없으면 같은 트랜잭션 앞에서 만든다.
 */
export async function redeemBasket(
  program: StapleProgram,
  vault: VaultState,
  mints: MintInfo[],
  books: VenueBook[],
  plan: RedeemPlan,
  table: AddressLookupTableAccount,
): Promise<string> {
  const connection = program.provider.connection;
  const user = program.provider.publicKey!;
  const recipients = vault.assets.map((slot, index) =>
    getAssociatedTokenAddressSync(slot.mint, user, true, mints[index].programId),
  );
  const receiptAccounts = plan.legs
    .filter((leg) => vault.venues[vault.positions[leg.position].venueIndex].kind === "ctoken")
    .map((leg) => ({
      mint: books[leg.position].receiptMint,
      account: getAssociatedTokenAddressSync(books[leg.position].receiptMint, user, true, TOKEN_PROGRAM_ID),
    }));
  const existing = await connection.getMultipleAccountsInfo(
    [...recipients, ...receiptAccounts.map((entry) => entry.account)],
    "confirmed",
  );
  const create: TransactionInstruction[] = [];
  recipients.forEach((account, index) => {
    if (!existing[index]) {
      create.push(
        createAssociatedTokenAccountIdempotentInstruction(user, account, user, vault.assets[index].mint, mints[index].programId),
      );
    }
  });
  receiptAccounts.forEach((entry, index) => {
    if (!existing[recipients.length + index]) {
      create.push(createAssociatedTokenAccountIdempotentInstruction(user, entry.account, user, entry.mint, TOKEN_PROGRAM_ID));
    }
  });

  const remaining: AccountMeta[] = [
    ...vault.assets.flatMap((slot, index) => [
      { pubkey: slot.mint, isSigner: false, isWritable: false },
      { pubkey: slot.reserve, isSigner: false, isWritable: true },
      { pubkey: recipients[index], isSigner: false, isWritable: true },
    ]),
    ...venueStateMetas(vault),
    ...plan.legs.flatMap((leg) => legMetas(program.programId, vault, books, leg.position, user)),
  ];
  const minimums = minimumsOf(plan).map(bn);
  const builder =
    plan.legs.length > 0
      ? program.methods.redeemWithVenues(bn(plan.shares), minimums)
      : program.methods.redeem(bn(plan.shares), minimums);
  const instruction = await builder
    .accountsPartial({
      user,
      vault: vault.address,
      shareMint: vault.shareMint,
      userShare: getAssociatedTokenAddressSync(vault.shareMint, user, true, TOKEN_PROGRAM_ID),
      tokenProgram: TOKEN_PROGRAM_ID,
      token2022Program: TOKEN_2022_PROGRAM_ID,
    })
    .remainingAccounts(remaining)
    .instruction();
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({
    payerKey: user,
    recentBlockhash: blockhash,
    instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }), ...create, instruction],
  }).compileToV0Message([table]);
  return program.provider.sendAndConfirm!(new VersionedTransaction(message));
}

// ------------------------------------------------------------------ 로컬 데모 바스켓

type BasketAsset = MockAsset & {
  /** 만들 때 관리자에게 먼저 발행해 둘 수량(시드 예치 + 랜딩처 시드). */
  seed: string;
  /** 관리자가 시드로 예치할 수량. */
  deposit: string;
};

/** staple-usd 데모 자산. 수치는 tests/staple_vault_baskets.ts의 staple-usd와 같다. */
export const USD_ASSETS: BasketAsset[] = [
  { symbol: "mUSDC", name: "Mock USDC", decimals: 6, programId: TOKEN_PROGRAM_ID, usdPrice: "1", cap: "1000000", maxWeightBps: 10_000, isRwa: false, grant: "1000", seed: "3000", deposit: "1000" },
  { symbol: "mUSDT", name: "Mock USDT", decimals: 6, programId: TOKEN_PROGRAM_ID, usdPrice: "1", cap: "1000000", maxWeightBps: 10_000, isRwa: false, grant: "1000", seed: "1500", deposit: "500" },
  { symbol: "mPYUSD", name: "Mock PYUSD", decimals: 6, programId: TOKEN_2022_PROGRAM_ID, usdPrice: "1", cap: "1000000", maxWeightBps: 10_000, isRwa: false, grant: "1000", seed: "1300", deposit: "300" },
  { symbol: "mUSDY", name: "Mock USDY", decimals: 6, programId: TOKEN_PROGRAM_ID, usdPrice: "1.05", cap: "1000000", maxWeightBps: 4_000, isRwa: true, grant: "200", seed: "200", deposit: "200" },
];

/** staple-sol 데모 자산. 가격은 SOL 기준이다. wSOL은 실제 네이티브 mint라 faucet이 없다(지갑 SOL을 감싼다). */
export const SOL_ASSETS: BasketAsset[] = [
  { symbol: "mJitoSOL", name: "Mock JitoSOL", decimals: 9, programId: TOKEN_PROGRAM_ID, usdPrice: "1.12", cap: "1000000", maxWeightBps: 4_000, isRwa: false, grant: "5", seed: "3", deposit: "3" },
  { symbol: "mMSOL", name: "Mock mSOL", decimals: 9, programId: TOKEN_PROGRAM_ID, usdPrice: "1.25", cap: "1000000", maxWeightBps: 4_000, isRwa: false, grant: "5", seed: "2", deposit: "2" },
  { symbol: "mINF", name: "Mock INF", decimals: 9, programId: TOKEN_2022_PROGRAM_ID, usdPrice: "1.3", cap: "1000000", maxWeightBps: 4_000, isRwa: false, grant: "5", seed: "2", deposit: "2" },
];

/** staple-sol에 먼저 감싸 넣는 SOL(로컬 기본값). */
export const SOL_SEED_WSOL = "10";

/**
 * 바스켓을 어디에 만드는지에 따라 달라지는 값.
 * - `maxPriceAgeSecs`: 가격과 교환비 유효 시간. 로컬은 하루, devnet은 가격을 갱신하는 운영자가 없으니 심사 기간을 덮게 길게 둔다.
 * - `airdrop`: 관리자 키에 에어드롭으로 SOL을 채울지. devnet은 에어드롭이 막혀 있어 미리 송금해 두고 false로 부른다.
 * - `wsolSeed`: staple-sol에 먼저 감싸 넣는 SOL. devnet에서는 실제 잔액에서 나가므로 작게 둔다.
 *   LST 시드 예치와 faucet 양도 같은 비율(wsolSeed ÷ 10)로 줄인다. 줄이지 않으면 LST 시드가 비중 한도 40%를 넘고,
 *   faucet으로 받은 LST를 한 번에 넣어도 한도에 걸린다.
 */
export type BasketOptions = { maxPriceAgeSecs?: number; airdrop?: boolean; wsolSeed?: string };

/** 랜딩처 세 곳. 상한은 tests/staple_vault_baskets.ts와 같다. 이름은 16바이트 안의 UTF-8. */
export const USD_VENUES = [
  { label: "Kamino형", kind: "ctoken" as const, maxWeightBps: 4_000 },
  { label: "Save형", kind: "ctoken" as const, maxWeightBps: 3_000 },
  { label: "marginfi형", kind: "shares" as const, maxWeightBps: 2_500 },
];

/**
 * 포지션(자산 → 랜딩처)과 랜딩처 시드. 시드 예치, 대출, 이자로 교환비가 1.02, 1.0, 1.01, 1.03이 된다.
 * `allocate`는 관리자(배분 담당)가 버퍼 20%를 넘게 남기고 보낸다.
 */
const USD_POSITIONS = [
  { asset: 0, venue: 0, seed: "1000", borrow: "500", interest: "20", allocate: "450" },
  { asset: 2, venue: 0, seed: "1000", borrow: "0", interest: "0", allocate: "200" },
  { asset: 1, venue: 1, seed: "1000", borrow: "400", interest: "10", allocate: "350" },
  { asset: 0, venue: 2, seed: "1000", borrow: "300", interest: "30", allocate: "300" },
];

export type BasketReport = {
  admin: PublicKey;
  vault: PublicKey;
  mints: { mint: PublicKey; symbol: string; programId: PublicKey; faucet: boolean }[];
  /** 상환 leg용 주소 조회 테이블(staple-usd만). */
  lookupTable: PublicKey | null;
};

type Step = (text: string) => void;

async function fund(connection: Connection, key: PublicKey, sol: number) {
  if ((await connection.getBalance(key, "confirmed")) < sol * 0.5 * 1e9) await airdrop(connection, key, sol);
}

function registerIx(program: StapleProgram, admin: PublicKey, vault: PublicKey, mint: PublicKey, asset: MockAsset, decimals: number) {
  return program.methods
    .registerAsset({
      price: bn(parseUnits(asset.usdPrice, PRICE_DECIMALS)),
      depositCap: bn(parseUnits(asset.cap, decimals)),
      maxWeightBps: asset.maxWeightBps,
      pythFeedId: Array(32).fill(0),
      isRwa: asset.isRwa,
    })
    .accountsPartial({
      admin,
      vault,
      assetMint: mint,
      reserve: reservePda(program.programId, vault, mint),
      tokenProgram: asset.programId,
    })
    .instruction();
}

function openFaucetIx(program: StapleProgram, admin: PublicKey, vault: PublicKey, mint: PublicKey, asset: MockAsset) {
  return program.methods
    .openFaucet(bn(parseUnits(asset.grant, asset.decimals)))
    .accountsPartial({ admin, vault, assetMint: mint, tokenProgram: asset.programId })
    .instruction();
}

async function initializeBasket(
  program: StapleProgram,
  admin: Keypair,
  params: { name: string; numeraire: Numeraire; bufferBps: number; maxPriceAgeSecs: number },
  assets: { mint: PublicKey; asset: MockAsset; faucet: boolean }[],
) {
  const vault = vaultPda(program.programId, admin.publicKey);
  const provider = program.provider as AnchorProvider;
  const first = new Transaction().add(
    await program.methods
      .initializeBasket({
        maxPriceAgeSecs: params.maxPriceAgeSecs,
        name: params.name,
        numeraire: params.numeraire === "sol" ? { sol: {} } : { usd: {} },
        allocator: admin.publicKey,
        bufferBps: params.bufferBps,
        maxRateAprBps: 2_000,
      })
      .accountsPartial({ admin: admin.publicKey })
      .instruction(),
  );
  await provider.sendAndConfirm(first);
  // 자산 하나씩(등록 + faucet 열기). 한 트랜잭션에 넣으면 1232바이트를 넘는다.
  for (const { mint, asset, faucet } of assets) {
    const transaction = new Transaction().add(
      await registerIx(program, admin.publicKey, vault, mint, asset, asset.decimals),
    );
    if (faucet) transaction.add(await openFaucetIx(program, admin.publicKey, vault, mint, asset));
    await provider.sendAndConfirm(transaction);
  }
  return vault;
}

/** 관리자가 시드로 예치한다. 포지션을 열기 전이라 랜딩처 계정은 필요 없다. */
async function seedDeposits(program: StapleProgram, admin: PublicKey, deposits: { mint: PublicKey; programId: PublicKey; amount: bigint }[]) {
  for (const entry of deposits) {
    const state = (await fetchVault(program, admin))!;
    await deposit(program, state, { mint: entry.mint, programId: entry.programId, mintAuthority: null }, entry.amount, 0n);
  }
}

/**
 * staple-usd 데모를 만든다. 서명은 모두 `admin` 키(관리자, 배분 담당, 랜딩처 운영자, 시드 예치자)다.
 * 로컬 validator 전용이다(에어드롭을 쓴다). 트랜잭션이 30개쯤이라 로컬에서 수십 초 걸린다.
 */
export async function createUsdBasket(
  connection: Connection,
  programId: PublicKey,
  admin: Keypair,
  onStep: Step = () => {},
  options: BasketOptions = {},
): Promise<BasketReport> {
  const wallet = keypairWallet(admin);
  const program = makeProgram(connection, wallet, programId);
  const venues = makeVenuePrograms(connection, wallet);
  const provider = program.provider as AnchorProvider;
  const vault = vaultPda(programId, admin.publicKey);

  if (options.airdrop !== false) {
    onStep("관리자 키에 로컬 SOL 지급");
    await fund(connection, admin.publicKey, 20);
  }

  onStep("모의 달러 토큰 4종 발행 (발행 권한은 faucet으로)");
  const mints: PublicKey[] = [];
  for (const asset of USD_ASSETS) {
    mints.push(
      await createMockMint(connection, admin, asset, {
        faucet: { programId, vault },
        seed: { owner: admin.publicKey, amount: parseUnits(asset.seed, asset.decimals) },
      }),
    );
  }

  onStep("staple-usd 금고 생성, 자산 등록, faucet 열기");
  await initializeBasket(
    program,
    admin,
    { name: "staple-usd", numeraire: "usd", bufferBps: 2_000, maxPriceAgeSecs: options.maxPriceAgeSecs ?? 86_400 },
    USD_ASSETS.map((asset, index) => ({ mint: mints[index], asset, faucet: true })),
  );

  onStep("시드 예치 (mUSDC 1,000, mUSDT 500, mPYUSD 300, mUSDY 200)");
  await seedDeposits(
    program,
    admin.publicKey,
    USD_ASSETS.map((asset, index) => ({
      mint: mints[index],
      programId: asset.programId,
      amount: parseUnits(asset.deposit, asset.decimals),
    })),
  );

  onStep("모의 랜딩처 준비 (Kamino형, Save형 cToken 준비금, marginfi형 몫 은행)");
  const states: { state: PublicKey; liquidity: PublicKey; receiptMint: PublicKey }[] = [];
  for (const spec of USD_POSITIONS) {
    const asset = USD_ASSETS[spec.asset];
    const mint = mints[spec.asset];
    const userLiquidity = getAssociatedTokenAddressSync(mint, admin.publicKey, true, asset.programId);
    const seed = bn(parseUnits(spec.seed, asset.decimals));
    const borrow = parseUnits(spec.borrow, asset.decimals);
    const interest = parseUnits(spec.interest, asset.decimals);
    if (USD_VENUES[spec.venue].kind === "ctoken") {
      const reserve = PublicKey.findProgramAddressSync(
        [Buffer.from("reserve"), admin.publicKey.toBuffer(), mint.toBuffer()],
        CTOKEN_PROGRAM_ID,
      )[0];
      await venues.ctoken.methods
        .initReserve()
        .accountsPartial({
          operator: admin.publicKey,
          liquidityMint: mint,
          liquidityTokenProgram: asset.programId,
          collateralTokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
      const book = await venues.ctoken.account.reserve.fetch(reserve);
      const userCollateral = getAssociatedTokenAddressSync(book.collateralMint, admin.publicKey, true, TOKEN_PROGRAM_ID);
      const transaction = new Transaction().add(
        createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, userCollateral, admin.publicKey, book.collateralMint, TOKEN_PROGRAM_ID),
        await venues.ctoken.methods
          .deposit(seed)
          .accountsPartial({
            owner: admin.publicKey,
            reserve,
            liquidityMint: mint,
            liquiditySupply: book.liquiditySupply,
            collateralMint: book.collateralMint,
            userLiquidity,
            userCollateral,
            liquidityTokenProgram: asset.programId,
          })
          .instruction(),
      );
      if (borrow > 0n) {
        transaction.add(
          await venues.ctoken.methods
            .borrow(bn(borrow))
            .accountsPartial({
              operator: admin.publicKey,
              reserve,
              liquidityMint: mint,
              liquiditySupply: book.liquiditySupply,
              operatorLiquidity: userLiquidity,
              liquidityTokenProgram: asset.programId,
            })
            .instruction(),
        );
      }
      if (interest > 0n) {
        transaction.add(
          await venues.ctoken.methods.accrueInterest(bn(interest)).accountsPartial({ operator: admin.publicKey, reserve }).instruction(),
        );
      }
      await provider.sendAndConfirm(transaction);
      states.push({ state: reserve, liquidity: book.liquiditySupply, receiptMint: book.collateralMint });
    } else {
      const bank = PublicKey.findProgramAddressSync(
        [Buffer.from("bank"), admin.publicKey.toBuffer(), mint.toBuffer()],
        SHARE_PROGRAM_ID,
      )[0];
      await venues.shares.methods
        .initBank()
        .accountsPartial({ operator: admin.publicKey, mint, tokenProgram: asset.programId })
        .rpc();
      const book = await venues.shares.account.bank.fetch(bank);
      const account = PublicKey.findProgramAddressSync(
        [Buffer.from("account"), bank.toBuffer(), admin.publicKey.toBuffer()],
        SHARE_PROGRAM_ID,
      )[0];
      const transaction = new Transaction().add(
        await venues.shares.methods
          .initAccount()
          .accountsPartial({ payer: admin.publicKey, owner: admin.publicKey, bank })
          .instruction(),
        await venues.shares.methods
          .deposit(seed)
          .accountsPartial({
            owner: admin.publicKey,
            bank,
            lendingAccount: account,
            mint,
            liquidityVault: book.liquidityVault,
            userToken: userLiquidity,
            tokenProgram: asset.programId,
          })
          .instruction(),
      );
      if (borrow > 0n) {
        transaction.add(
          await venues.shares.methods
            .borrow(bn(borrow))
            .accountsPartial({
              operator: admin.publicKey,
              bank,
              mint,
              liquidityVault: book.liquidityVault,
              operatorToken: userLiquidity,
              tokenProgram: asset.programId,
            })
            .instruction(),
        );
      }
      if (interest > 0n) {
        transaction.add(
          await venues.shares.methods.accrueInterest(bn(interest)).accountsPartial({ operator: admin.publicKey, bank }).instruction(),
        );
      }
      await provider.sendAndConfirm(transaction);
      states.push({ state: bank, liquidity: book.liquidityVault, receiptMint: bank });
    }
  }

  onStep("랜딩처 세 곳 등록과 포지션 네 개 열기");
  const register = new Transaction();
  for (const venue of USD_VENUES) {
    register.add(
      await program.methods
        .registerVenue(venue.kind === "ctoken" ? { mockCToken: {} } : { mockShares: {} }, venue.maxWeightBps, venue.label)
        .accountsPartial({ admin: admin.publicKey, vault })
        .instruction(),
    );
  }
  await provider.sendAndConfirm(register);
  for (const [index, spec] of USD_POSITIONS.entries()) {
    const asset = USD_ASSETS[spec.asset];
    const { state } = states[index];
    const authority = venueAuthorityPda(programId, vault, spec.venue);
    if (USD_VENUES[spec.venue].kind === "ctoken") {
      await program.methods
        .addCtokenPosition(spec.venue)
        .accountsPartial({
          admin: admin.publicKey,
          vault,
          assetMint: mints[spec.asset],
          venueState: state,
          receiptMint: states[index].receiptMint,
          venueAuthority: authority,
          receipt: receiptPda(programId, vault, state),
          staging: stagingPda(programId, vault, state),
          assetTokenProgram: asset.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
    } else {
      await program.methods
        .addSharePosition(spec.venue)
        .accountsPartial({
          admin: admin.publicKey,
          vault,
          assetMint: mints[spec.asset],
          venueState: state,
          lendingAccount: PublicKey.findProgramAddressSync(
            [Buffer.from("account"), state.toBuffer(), authority.toBuffer()],
            SHARE_PROGRAM_ID,
          )[0],
          venueAuthority: authority,
          staging: stagingPda(programId, vault, state),
          venueProgram: SHARE_PROGRAM_ID,
          assetTokenProgram: asset.programId,
        })
        .rpc();
    }
  }

  onStep("배분: 버퍼 20%를 넘게 남기고 랜딩처로 보내기");
  for (const [index, spec] of USD_POSITIONS.entries()) {
    const asset = USD_ASSETS[spec.asset];
    const state = (await fetchVault(program, admin.publicKey))!;
    const position = state.positions[index];
    await program.methods
      .allocate(index, bn(parseUnits(spec.allocate, asset.decimals)))
      .accountsPartial({
        allocator: admin.publicKey,
        vault,
        assetMint: mints[spec.asset],
        reserve: reservePda(programId, vault, mints[spec.asset]),
        venueProgram: state.venues[spec.venue].program,
        venueState: position.venueState,
        venueLiquidity: states[index].liquidity,
        receiptMint: states[index].receiptMint,
        receipt: position.receipt,
        staging: position.staging,
        venueAuthority: venueAuthorityPda(programId, vault, spec.venue),
        assetTokenProgram: asset.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  onStep("상환용 주소 조회 테이블 만들기");
  const state = (await fetchVault(program, admin.publicKey))!;
  const books = await fetchVenueBooks(connection, state);
  const table = await createLookupTable(provider, basketTableAddresses(programId, state, books));

  return {
    admin: admin.publicKey,
    vault,
    mints: USD_ASSETS.map((asset, index) => ({ mint: mints[index], symbol: asset.symbol, programId: asset.programId, faucet: true })),
    lookupTable: table.key,
  };
}

/** staple-sol 데모를 만든다(랜딩처 없음). wSOL은 관리자의 SOL을 감싸 넣는다. 로컬 전용. */
export async function createSolBasket(
  connection: Connection,
  programId: PublicKey,
  admin: Keypair,
  onStep: Step = () => {},
  options: BasketOptions = {},
): Promise<BasketReport> {
  const program = makeProgram(connection, keypairWallet(admin), programId);
  const vault = vaultPda(programId, admin.publicKey);

  if (options.airdrop !== false) {
    onStep("관리자 키에 로컬 SOL 지급");
    await fund(connection, admin.publicKey, 20);
  }
  const wsolSeed = options.wsolSeed ?? SOL_SEED_WSOL;
  const scaled = (value: string, decimals: number) =>
    (parseUnits(value, decimals) * parseUnits(wsolSeed, 9)) / parseUnits(SOL_SEED_WSOL, 9);
  const assets = SOL_ASSETS.map((asset) => ({
    ...asset,
    seed: formatUnits(scaled(asset.seed, asset.decimals), asset.decimals),
    deposit: formatUnits(scaled(asset.deposit, asset.decimals), asset.decimals),
    grant: formatUnits(scaled(asset.grant, asset.decimals), asset.decimals),
  }));

  onStep("모의 LST 3종 발행 (발행 권한은 faucet으로)");
  const mints: PublicKey[] = [];
  for (const asset of assets) {
    mints.push(
      await createMockMint(connection, admin, asset, {
        faucet: { programId, vault },
        seed: { owner: admin.publicKey, amount: parseUnits(asset.seed, asset.decimals) },
      }),
    );
  }

  onStep("staple-sol 금고 생성, 자산 등록 (wSOL은 faucet 없음)");
  const wsol: MockAsset = {
    symbol: "wSOL",
    name: "Wrapped SOL",
    decimals: 9,
    programId: TOKEN_PROGRAM_ID,
    usdPrice: "1",
    cap: "1000000",
    maxWeightBps: 10_000,
    isRwa: false,
    grant: "0",
  };
  await initializeBasket(program, admin, { name: "staple-sol", numeraire: "sol", bufferBps: 0, maxPriceAgeSecs: options.maxPriceAgeSecs ?? 86_400 }, [
    { mint: NATIVE_MINT, asset: wsol, faucet: false },
    ...assets.map((asset, index) => ({ mint: mints[index], asset, faucet: true })),
  ]);

  onStep(
    `시드 예치 (wSOL ${wsolSeed}, ${assets.map((asset) => `${asset.symbol} ${prettyUnits(parseUnits(asset.deposit, asset.decimals), asset.decimals, 0)}`).join(", ")})`,
  );
  await seedDeposits(program, admin.publicKey, [
    { mint: NATIVE_MINT, programId: TOKEN_PROGRAM_ID, amount: parseUnits(wsolSeed, 9) },
    ...assets.map((asset, index) => ({
      mint: mints[index],
      programId: asset.programId,
      amount: parseUnits(asset.deposit, asset.decimals),
    })),
  ]);
  return {
    admin: admin.publicKey,
    vault,
    mints: [
      { mint: NATIVE_MINT, symbol: "wSOL", programId: TOKEN_PROGRAM_ID, faucet: false },
      ...assets.map((asset, index) => ({ mint: mints[index], symbol: asset.symbol, programId: asset.programId, faucet: true })),
    ],
    lookupTable: null,
  };
}

/**
 * 로컬 시연: 랜딩처 `venueIndex`의 사용률을 바꾼다. 운영자(데모 관리자 키)가 대출하거나 갚는다.
 * `full`이면 가용 유동성을 모두 빌려 사용률 100%로 만든다. 아니면 사용률이 40%가 되게 대출을 갚는다.
 * 대출과 상환은 총 유동성을 바꾸지 않으므로 교환비와 NAV는 그대로다.
 */
export async function setVenueUtilization(
  connection: Connection,
  operator: Keypair,
  vault: VaultState,
  mints: MintInfo[],
  books: VenueBook[],
  venueIndex: number,
  full: boolean,
): Promise<string[]> {
  const venues = makeVenuePrograms(connection, keypairWallet(operator));
  const signatures: string[] = [];
  for (const [index, position] of vault.positions.entries()) {
    if (position.venueIndex !== venueIndex) continue;
    const book = books[index];
    if (!book.operator.equals(operator.publicKey)) throw new Error("이 브라우저가 만든 랜딩처가 아니라 운영자 키가 없다");
    const slot = vault.assets[position.assetIndex];
    const programId = mints[position.assetIndex].programId;
    const operatorToken = getAssociatedTokenAddressSync(slot.mint, operator.publicKey, true, programId);
    const target = full ? book.total : (book.total * 4n) / 10n;
    const borrow = full ? book.available : 0n;
    const repay = full ? 0n : satSub(book.borrowed, target);
    if (borrow === 0n && repay === 0n) continue;
    const amount = bn(borrow > 0n ? borrow : repay);
    if (vault.venues[venueIndex].kind === "ctoken") {
      const accounts = {
        operator: operator.publicKey,
        reserve: position.venueState,
        liquidityMint: slot.mint,
        liquiditySupply: book.liquidity,
        operatorLiquidity: operatorToken,
        liquidityTokenProgram: programId,
      };
      signatures.push(
        await (borrow > 0n ? venues.ctoken.methods.borrow(amount) : venues.ctoken.methods.repay(amount)).accountsPartial(accounts).rpc(),
      );
    } else {
      const accounts = {
        operator: operator.publicKey,
        bank: position.venueState,
        mint: slot.mint,
        liquidityVault: book.liquidity,
        operatorToken,
        tokenProgram: programId,
      };
      signatures.push(
        await (borrow > 0n ? venues.shares.methods.borrow(amount) : venues.shares.methods.repay(amount)).accountsPartial(accounts).rpc(),
      );
    }
  }
  return signatures;
}

// 바스켓 화면(staple-usd, staple-sol)이 부르는 클라이언트 코드(src/lib)를 로컬 validator에 그대로 돌린다.
// 화면의 상환 미리보기(버퍼에서 / 랜딩처에서 꺼냄 / 영수증 토큰으로)를 만드는 `planRedeem`이 프로그램이
// 실제로 내준 양과 같은지 본다.
//
//   bash app/scripts/localnet.sh            # validator, STAPLE, 모의 랜딩처 두 개
//   cd app && yarn e2e:baskets              # 이 파일
//
// 환경변수: STPL_RPC_URL (기본 http://127.0.0.1:8899)

import { NATIVE_MINT, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, unpackAccount } from "@solana/spl-token";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  CTOKEN_PROGRAM_ID,
  SHARE_PROGRAM_ID,
  basketTable,
  basketTableAddresses,
  createSolBasket,
  createUsdBasket,
  fetchVenueBooks,
  findBasketTable,
  liveRates,
  maxRedeemable,
  planRedeem,
  redeemBasket,
  setVenueUtilization,
  type RedeemPlan,
  type VenueBook,
} from "../src/lib/baskets";
import { explainError } from "../src/lib/errors";
import {
  RATE_SCALE,
  SHARE_DECIMALS,
  assetValue,
  expectedRedeem,
  expectedShares,
  formatUnits,
  navOf,
  parseUnits,
  rateText,
  venueValue,
  type VaultState,
} from "../src/lib/staple";
import {
  airdrop,
  claimFaucets,
  deposit,
  fetchFaucets,
  fetchHoldings,
  fetchMintInfos,
  fetchVault,
  keypairWallet,
  makeProgram,
  programDeployed,
  redeem,
  simulateNav,
  type MintInfo,
  type StapleProgram,
} from "../src/lib/vault";

const RPC_URL = process.env.STPL_RPC_URL ?? "http://127.0.0.1:8899";
const connection = new Connection(RPC_URL, "confirmed");

let failures = 0;
function check(label: string, actual: string, expected: string) {
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}: ${actual}${ok ? "" : ` (기대 ${expected})`}`);
}

async function expectRejected(label: string, action: Promise<unknown>, code: string) {
  try {
    await action;
    failures += 1;
    console.log(`FAIL  ${label}: 통과했다 (기대 ${code})`);
  } catch (error) {
    check(label, explainError(error).code ?? "없음", code);
  }
}

const units = (value: bigint, decimals: number) => formatUnits(value, decimals);

async function chainNow(): Promise<number> {
  const time = await connection.getBlockTime(await connection.getSlot("confirmed"));
  return time ?? Math.floor(Date.now() / 1000);
}

type Basket = { program: StapleProgram; vault: VaultState; mints: MintInfo[]; books: VenueBook[] };

async function load(program: StapleProgram, admin: PublicKey): Promise<Basket> {
  const vault = (await fetchVault(program, admin))!;
  const mints = await fetchMintInfos(connection, vault.assets.map((slot) => slot.mint));
  const books = await fetchVenueBooks(connection, vault);
  return { program, vault, mints, books };
}

/** 계획대로 상환하고, 자산마다 받은 토큰과 영수증 토큰이 계획과 같은지 본다. */
async function redeemAndCompare(label: string, basket: Basket, plan: RedeemPlan) {
  const { program, vault, mints, books } = basket;
  const user = program.provider.publicKey!;
  const before = await fetchHoldings(connection, user, mints, null);
  const receipts = plan.legs.map((leg) => getAssociatedTokenAddressSync(books[leg.position].receiptMint, user, true, TOKEN_PROGRAM_ID));
  const receiptBefore = await tokenAmounts(receipts);
  const table = await basketTable(program, vault, books);
  await redeemBasket(program, vault, mints, books, plan, table);
  const after = await fetchHoldings(connection, user, mints, null);
  const receiptAfter = await tokenAmounts(receipts);
  vault.assets.forEach((slot, index) => {
    check(`${label} 자산 ${index} 받은 토큰`, units(after.assets[index] - before.assets[index], slot.decimals), units(plan.cash[index], slot.decimals));
  });
  plan.legs.forEach((leg, index) => {
    const decimals = vault.assets[vault.positions[leg.position].assetIndex].decimals;
    if (vault.venues[vault.positions[leg.position].venueIndex].kind !== "ctoken") return;
    check(
      `${label} 포지션 ${leg.position} 받은 영수증`,
      units(receiptAfter[index] - receiptBefore[index], decimals),
      units(leg.inKindUnits, decimals),
    );
  });
}

async function tokenAmounts(accounts: PublicKey[]): Promise<bigint[]> {
  if (accounts.length === 0) return [];
  const infos = await connection.getMultipleAccountsInfo(accounts, "confirmed");
  return infos.map((info, index) => (info ? unpackAccount(accounts[index], info, TOKEN_PROGRAM_ID).amount : 0n));
}

function describe(plan: RedeemPlan, vault: VaultState): string {
  if (plan.block) return `거절 ${plan.block.code}`;
  return plan.legs
    .map((leg) => {
      const venue = vault.venues[vault.positions[leg.position].venueIndex].label;
      const parts = [];
      if (leg.withdrawAmount > 0n) parts.push(`출금 ${leg.withdrawAmount}`);
      if (leg.inKindUnits > 0n) parts.push(`영수증 ${leg.inKindUnits}개(${leg.inKindSettled}어치)`);
      return `${venue}: ${parts.join(", ") || "없음"}`;
    })
    .join(" / ") || "버퍼만";
}

async function staplesUsd() {
  console.log("\n== staple-usd ==");
  const admin = Keypair.generate();
  const alice = Keypair.generate();
  const steps: string[] = [];
  const report = await createUsdBasket(connection, makeProgram(connection, keypairWallet(admin)).programId, admin, (step) =>
    steps.push(step),
  );
  check("만들기 단계 수", String(steps.length), "8");
  const asAdmin = makeProgram(connection, keypairWallet(admin));
  const asAlice = makeProgram(connection, keypairWallet(alice));
  let basket = await load(asAdmin, report.admin);
  const { vault } = basket;
  check("이름과 단위", `${vault.name} ${vault.numeraire}`, "staple-usd usd");
  check("자산, 랜딩처, 포지션 수", `${vault.assets.length} ${vault.venues.length} ${vault.positions.length}`, "4 3 4");
  check("랜딩처 이름", vault.venues.map((venue) => `${venue.label}(${venue.kind}, ${venue.maxWeightBps / 100}%)`).join(" "), "Kamino형(ctoken, 40%) Save형(ctoken, 30%) marginfi형(shares, 25%)");
  // 배분하면 랜딩처 반올림 이익으로 교환비가 10^-9쯤 오른다. 소수 넷째 자리까지 본다.
  check("포지션 교환비", vault.positions.map((position) => rateText(position.rate)).join(" "), "1.0200 1.0000 1.0100 1.0300");
  const nav = await simulateNav(asAdmin, vault);
  check("NAV(시뮬레이션) = 같은 식의 클라이언트 계산", units(nav.navUsd, 6), units(navOf(vault), 6));
  check("NAV 약 2,010 USD", String(nav.navUsd > 2_009_990_000n && nav.navUsd <= 2_010_000_000n), "true");
  check(
    "랜딩처에 나간 가치(시뮬레이션) = 처별 합",
    units(nav.deployedUsd, 6),
    units(vault.venues.reduce((sum, _, index) => sum + venueValue(vault, index), 0n), 6),
  );
  vault.venues.forEach((venue, index) => {
    const weight = Number((venueValue(vault, index, true) * 10_000n) / nav.navUsd);
    check(`${venue.label} 비중 <= 상한`, String(weight <= venue.maxWeightBps), "true");
  });
  check(
    "버퍼 (USDC, USDT, PYUSD, USDY)",
    vault.assets.map((slot) => units(slot.balance, 6)).join(" "),
    ["250.000000", "150.000000", "100.000000", "200.000000"].join(" "),
  );
  const needed = basketTableAddresses(asAdmin.programId, vault, basket.books);
  check("주소 조회 테이블을 관리자 키로 찾음", String(Boolean(await findBasketTable(connection, vault, needed))), "true");
  check("모의 랜딩처 프로그램", `${CTOKEN_PROGRAM_ID.equals(vault.venues[0].program)} ${SHARE_PROGRAM_ID.equals(vault.venues[2].program)}`, "true true");

  await airdrop(connection, alice.publicKey, 2);
  const faucets = await fetchFaucets(asAlice, vault.address, vault.assets.map((slot) => slot.mint), alice.publicKey);
  await claimFaucets(asAlice, basket.mints, faucets);
  const wallet = await fetchHoldings(connection, alice.publicKey, basket.mints, vault.shareMint);
  check("faucet (USDC, USDT, PYUSD, USDY)", wallet.assets.map((amount) => units(amount, 6)).join(" "), ["1000.000000", "1000.000000", "1000.000000", "200.000000"].join(" "));

  // 예치: 랜딩처 지금 교환비로 NAV를 올림해 지분을 잰다(화면 미리보기와 같은 식).
  basket = await load(asAlice, report.admin);
  const amount = parseUnits("1000", 6);
  const expected = expectedShares(basket.vault, assetValue(amount, basket.vault.assets[0].price, 6), liveRates(basket.vault, basket.books));
  await deposit(asAlice, basket.vault, basket.mints[0], amount, (expected * 995n) / 1000n);
  const afterDeposit = await fetchHoldings(connection, alice.publicKey, basket.mints, basket.vault.shareMint);
  check("예치 1,000 mUSDC로 받은 staple-usd = 미리보기", units(afterDeposit.staple, 6), units(expected, 6));

  // 1) 버퍼로 충분한 상환
  basket = await load(asAlice, report.admin);
  let plan = planRedeem(basket.vault, basket.books, parseUnits("100", SHARE_DECIMALS), await chainNow());
  check("100 상환 계획", describe(plan, basket.vault), "버퍼만");
  check("버퍼만 쓰는 몫 = 버퍼 경로 식", plan.cash.map(String).join(" "), expectedRedeem(basket.vault, plan.shares).map(String).join(" "));
  await redeemAndCompare("100 상환", basket, plan);

  // 2) USDT 버퍼가 모자라 Save형에서 꺼내는 상환
  basket = await load(asAlice, report.admin);
  plan = planRedeem(basket.vault, basket.books, parseUnits("850", SHARE_DECIMALS), await chainNow());
  const saveLeg = plan.legs.find((leg) => leg.position === 2);
  check("850 상환 계획에 Save형 출금 leg", String(Boolean(saveLeg && saveLeg.withdrawAmount > 0n && saveLeg.inKindUnits === 0n)), "true");
  console.log(`      계획: ${describe(plan, basket.vault)}`);
  const saveBefore = basket.books[2].available;
  await redeemAndCompare("850 상환", basket, plan);
  basket = await load(asAlice, report.admin);
  check("Save형 가용 유동성이 꺼낸 만큼 줄었다", units(saveBefore - basket.books[2].available, 6), units(saveLeg?.withdrawAmount ?? 0n, 6));
  check("USDT 버퍼가 바닥났다", String(basket.vault.assets[1].balance < parseUnits("1", 6)), "true");

  // 3) Save형 사용률 100%: 현금으로 못 꺼내 cToken 영수증으로 받는다
  const liveBefore = liveRates(basket.vault, basket.books)[2];
  await setVenueUtilization(connection, admin, basket.vault, basket.mints, basket.books, 1, true);
  basket = await load(asAlice, report.admin);
  check("Save형 가용 유동성 0", units(basket.books[2].available, 6), "0.000000");
  check("대출만 늘어 Save형 지금 교환비는 그대로", formatUnits(liveRates(basket.vault, basket.books)[2], 12), formatUnits(liveBefore, 12));
  const left = (await fetchHoldings(connection, alice.publicKey, basket.mints, basket.vault.shareMint)).staple;
  plan = planRedeem(basket.vault, basket.books, left, await chainNow());
  const inKindLeg = plan.legs.find((leg) => leg.position === 2);
  check("남은 지분 상환 계획에 Save형 영수증 leg", String(Boolean(inKindLeg && inKindLeg.inKindUnits > 0n && inKindLeg.withdrawAmount === 0n)), "true");
  console.log(`      계획: ${describe(plan, basket.vault)}`);
  check("영수증 몫 >= 영수증 지금 가치", String((inKindLeg?.inKindSettled ?? 0n) >= (inKindLeg?.inKindWorth ?? 0n)), "true");
  await redeemAndCompare("사용률 100% 상환", basket, plan);
  basket = await load(asAlice, report.admin);

  // 4) 몫형(marginfi형)은 영수증을 넘길 수 없다: 크게 상환하면 프로그램이 거절하고, 최대량은 통과한다
  await setVenueUtilization(connection, admin, basket.vault, basket.mints, basket.books, 0, true);
  basket = await load(asAdmin, report.admin);
  await setVenueUtilization(connection, admin, basket.vault, basket.mints, basket.books, 2, true);
  basket = await load(asAdmin, report.admin);
  const seedShares = (await fetchHoldings(connection, admin.publicKey, basket.mints, basket.vault.shareMint)).staple;
  const big = (seedShares * 9n) / 10n;
  plan = planRedeem(basket.vault, basket.books, big, await chainNow());
  check("세 곳 모두 100%에서 큰 상환은 계획 단계에서 막힘", plan.block?.code ?? "없음", "InsufficientLiquidity");
  const forced: RedeemPlan = { ...plan, block: null, cash: plan.owed, inKind: plan.owed.map(() => 0n) };
  await expectRejected(
    "같은 상환을 보내면 프로그램도 거절",
    (async () => redeemBasket(asAdmin, basket.vault, basket.mints, basket.books, { ...forced, legs: plan.legs }, await basketTable(asAdmin, basket.vault, basket.books)))(),
    "InsufficientLiquidity",
  );
  const now = await chainNow();
  const most = maxRedeemable(basket.vault, basket.books, big, now);
  check("최대 상환량은 0보다 크고 요청보다 작다", String(most > 0n && most < big), "true");
  console.log(`      최대 ${units(most, 6)} / 요청 ${units(big, 6)}`);
  plan = planRedeem(basket.vault, basket.books, most, now);
  check("최대 상환량 계획은 통과", plan.block?.code ?? "통과", "통과");
  console.log(`      계획: ${describe(plan, basket.vault)}`);
  await redeemAndCompare("최대량 상환", basket, plan);
  basket = await load(asAdmin, report.admin);
  const stuck = planRedeem(basket.vault, basket.books, parseUnits("1", SHARE_DECIMALS), await chainNow());
  check("Kamino형 영수증을 다 넘긴 뒤 USDC는 몫형뿐이라 1개도 막힘", stuck.block?.code ?? "통과", "InsufficientLiquidity");

  // 5) 되돌리기: 대출을 갚아 사용률 40%로. 교환비와 NAV는 그대로다.
  const navBefore = (await simulateNav(asAdmin, basket.vault)).navUsd;
  for (const venue of [0, 1, 2]) {
    await setVenueUtilization(connection, admin, basket.vault, basket.mints, basket.books, venue, false);
    basket = await load(asAdmin, report.admin);
  }
  check("되돌린 뒤 세 곳 모두 가용 유동성 있음", String(basket.books.every((book) => book.available > 0n)), "true");
  check("되돌려도 NAV 그대로", units((await simulateNav(asAdmin, basket.vault)).navUsd, 6), units(navBefore, 6));
  check("교환비는 1.0 이상", String(basket.vault.positions.every((position) => position.rate >= RATE_SCALE)), "true");
  const unstuck = planRedeem(basket.vault, basket.books, parseUnits("1", SHARE_DECIMALS), await chainNow());
  check("되돌린 뒤 1개 상환은 marginfi형 출금으로 통과", `${unstuck.block?.code ?? "통과"} ${describe(unstuck, basket.vault).includes("marginfi형: 출금")}`, "통과 true");
  await redeemAndCompare("되돌린 뒤 1개 상환", basket, unstuck);
}

async function stapleSol() {
  console.log("\n== staple-sol ==");
  const admin = Keypair.generate();
  const sam = Keypair.generate();
  const report = await createSolBasket(connection, makeProgram(connection, keypairWallet(admin)).programId, admin);
  const asSam = makeProgram(connection, keypairWallet(sam));
  let basket = await load(asSam, report.admin);
  check("이름과 단위", `${basket.vault.name} ${basket.vault.numeraire}`, "staple-sol sol");
  check("첫 자산은 wSOL(네이티브 mint)", basket.vault.assets[0].mint.toBase58(), NATIVE_MINT.toBase58());
  const nav = await simulateNav(asSam, basket.vault);
  check("NAV 18.46 SOL (10 + 3×1.12 + 2×1.25 + 2×1.30)", units(nav.navUsd, 6), "18.460000");

  await airdrop(connection, sam.publicKey, 5);
  const amount = parseUnits("2", 9);
  const expected = expectedShares(basket.vault, assetValue(amount, basket.vault.assets[0].price, 9));
  await deposit(asSam, basket.vault, basket.mints[0], amount, (expected * 995n) / 1000n);
  let wallet = await fetchHoldings(connection, sam.publicKey, basket.mints, basket.vault.shareMint);
  check("SOL 2개를 감싸 예치해 받은 staple-sol = 미리보기", units(wallet.staple, 6), units(expected, 6));
  check("wSOL 계정에 남은 것 없음", units(wallet.assets[0], 9), "0.000000000");

  const faucets = await fetchFaucets(asSam, basket.vault.address, basket.vault.assets.map((slot) => slot.mint), sam.publicKey);
  check("faucet은 LST 셋만 (wSOL 없음)", faucets.map((faucet) => (faucet.open ? "열림" : "없음")).join(" "), "없음 열림 열림 열림");
  await claimFaucets(asSam, basket.mints, faucets);
  basket = await load(asSam, report.admin);
  const lst = parseUnits("1", 9);
  const expectedLst = expectedShares(basket.vault, assetValue(lst, basket.vault.assets[1].price, 9));
  const before = (await fetchHoldings(connection, sam.publicKey, basket.mints, basket.vault.shareMint)).staple;
  await deposit(asSam, basket.vault, basket.mints[1], lst, (expectedLst * 995n) / 1000n);
  wallet = await fetchHoldings(connection, sam.publicKey, basket.mints, basket.vault.shareMint);
  check("mJitoSOL 1개(1.12 SOL)로 받은 staple-sol = 미리보기", units(wallet.staple - before, 6), units(expectedLst, 6));

  basket = await load(asSam, report.admin);
  const shares = wallet.staple;
  const payout = expectedRedeem(basket.vault, shares);
  const plan = planRedeem(basket.vault, basket.books, shares, await chainNow());
  check("랜딩처 없는 바스켓의 상환 계획 = 버퍼 경로 식", plan.cash.map(String).join(" "), payout.map(String).join(" "));
  const held = await fetchHoldings(connection, sam.publicKey, basket.mints, null);
  await redeem(asSam, basket.vault, basket.mints, shares, payout.map((value) => (value * 995n) / 1000n));
  const after = await fetchHoldings(connection, sam.publicKey, basket.mints, null);
  basket.vault.assets.forEach((slot, index) => {
    check(`상환 자산 ${index} 받은 양`, units(after.assets[index] - held.assets[index], slot.decimals), units(payout[index], slot.decimals));
  });
}

async function main() {
  console.log(`RPC ${RPC_URL}`);
  const probe = makeProgram(connection, keypairWallet(Keypair.generate()));
  for (const [name, id] of [
    ["staple_vault", probe.programId],
    ["mock_ctoken_lending", CTOKEN_PROGRAM_ID],
    ["mock_share_lending", SHARE_PROGRAM_ID],
  ] as const) {
    check(`${name} 배포`, String(await programDeployed(connection, id)), "true");
  }
  if (failures > 0) {
    console.log("\n프로그램이 없다. bash app/scripts/localnet.sh 로 배포한다.");
    process.exit(1);
  }
  await staplesUsd();
  await stapleSol();
  console.log(failures === 0 ? "\n모두 통과" : `\n실패 ${failures}개`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  const explained = explainError(error);
  console.error("중단:", explained.code ?? "", explained.title, explained.detail);
  if (explained.logs) console.error(explained.logs.slice(-15).join("\n"));
  process.exit(1);
});

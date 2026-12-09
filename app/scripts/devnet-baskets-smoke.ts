// devnet의 staple-usd와 staple-sol에 사용자 지갑으로 faucet 받기, 예치, 상환을 해 본다.
// 웹 앱의 단추가 부르는 함수(src/lib)를 그대로 쓰고, 프로그램이 내준 양이 화면 미리보기와 같은지 본다.
//
//   cd app && yarn devnet:baskets-smoke
//
// staple-usd: faucet 4종, 1,000 mUSDC 예치, 100 상환(버퍼만), 남은 지분 상환(버퍼가 모자라 랜딩처에서 꺼냄).
// staple-sol: faucet 3종(LST 0.5개씩), SOL 0.1을 wSOL로 감싸 예치, 받은 지분의 절반 상환.
//
// 환경변수
//   STPL_DEVNET_USER_KEYPAIR  시험 사용자. 기본 ~/.config/solana/stpl-hackathon/devnet-user.json
//   STPL_DEVNET_KEYPAIR       사용자 SOL이 0.25 미만이면 여기서 0.4까지 채운다. 기본 devnet-admin.json
//   STPL_DEPLOYMENT_FILE      배포 기록 파일. 기본 src/deployments/devnet.json
//   STPL_RPC_URL              기본 https://api.devnet.solana.com
//
// 키 파일 내용은 읽기만 하고 출력하지 않는다.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NATIVE_MINT } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  basketTable,
  fetchVenueBooks,
  liveRates,
  planRedeem,
  redeemBasket,
  type RedeemPlan,
  type VenueBook,
} from "../src/lib/baskets";
import { explainError } from "../src/lib/errors";
import { SHARE_DECIMALS, assetValue, expectedRedeem, expectedShares, formatUnits, parseUnits, type VaultState } from "../src/lib/staple";
import {
  claimFaucets,
  deposit,
  fetchFaucets,
  fetchHoldings,
  fetchMintInfos,
  fetchVault,
  keypairWallet,
  makeProgram,
  redeem,
  simulateNav,
  type MintInfo,
  type StapleProgram,
} from "../src/lib/vault";

const RPC_URL = process.env.STPL_RPC_URL ?? "https://api.devnet.solana.com";
const keyDir = join(homedir(), ".config/solana/stpl-hackathon");
const USER_PATH = process.env.STPL_DEVNET_USER_KEYPAIR ?? join(keyDir, "devnet-user.json");
const FUNDER_PATH = process.env.STPL_DEVNET_KEYPAIR ?? join(keyDir, "devnet-admin.json");
const DEPLOYMENT_PATH = process.env.STPL_DEPLOYMENT_FILE ?? fileURLToPath(new URL("../src/deployments/devnet.json", import.meta.url));

const connection = new Connection(RPC_URL, "confirmed");
const loadKeypair = (path: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
const units = (value: bigint, decimals: number) => formatUnits(value, decimals);
const explorer = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;

let failures = 0;
function check(label: string, actual: string, expected: string) {
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}: ${actual}${ok ? "" : ` (기대 ${expected})`}`);
}

async function chainNow(): Promise<number> {
  const time = await connection.getBlockTime(await connection.getSlot("confirmed"));
  return time ?? Math.floor(Date.now() / 1000);
}

type Basket = { program: StapleProgram; vault: VaultState; mints: MintInfo[]; books: VenueBook[] };

async function load(program: StapleProgram, admin: PublicKey): Promise<Basket> {
  const vault = await fetchVault(program, admin);
  if (!vault) throw new Error(`금고가 없다 (관리자 ${admin.toBase58()})`);
  const mints = await fetchMintInfos(connection, vault.assets.map((slot) => slot.mint));
  const books = await fetchVenueBooks(connection, vault);
  return { program, vault, mints, books };
}

/** 계획을 사람이 읽는 한 줄로. 화면의 경로 표시와 같은 내용이다. */
function describe(plan: RedeemPlan, vault: VaultState): string {
  if (plan.block) return `거절 ${plan.block.code}`;
  if (plan.legs.length === 0) return "버퍼만";
  return plan.legs
    .map((leg) => {
      const venue = vault.venues[vault.positions[leg.position].venueIndex].label;
      const parts = [];
      if (leg.withdrawAmount > 0n) parts.push("출금");
      if (leg.inKindUnits > 0n) parts.push("영수증");
      return `${venue} ${parts.join("+")}`;
    })
    .join(", ");
}

/** 화면의 상환 단추와 같은 경로(주소 조회 테이블 + redeemBasket)로 상환하고 받은 양을 계획과 견준다. */
async function redeemAndCompare(label: string, basket: Basket, plan: RedeemPlan) {
  const { program, vault, mints, books } = basket;
  const user = program.provider.publicKey!;
  const before = await fetchHoldings(connection, user, mints, null);
  const table = await basketTable(program, vault, books);
  const signature = await redeemBasket(program, vault, mints, books, plan, table);
  console.log(`상환    ${label}  ${explorer(signature)}`);
  const after = await fetchHoldings(connection, user, mints, null);
  check(
    `${label} 받은 자산 = 미리보기`,
    vault.assets.map((slot, index) => units(after.assets[index] - before.assets[index], slot.decimals)).join(" "),
    vault.assets.map((slot, index) => units(plan.cash[index], slot.decimals)).join(" "),
  );
}

async function claim(program: StapleProgram, basket: Basket, label: string, expected: string) {
  const user = program.provider.publicKey!;
  let faucets = await fetchFaucets(program, basket.vault.address, basket.mints.map((info) => info.mint), user);
  const open = faucets.filter((faucet) => faucet?.open);
  if (open.some((faucet) => faucet?.claimed === false)) {
    const before = await fetchHoldings(connection, user, basket.mints, null);
    const signature = await claimFaucets(program, basket.mints, faucets);
    console.log(`faucet  ${label}  ${explorer(signature)}`);
    const after = await fetchHoldings(connection, user, basket.mints, null);
    check(
      `${label} faucet으로 받은 양`,
      basket.vault.assets.map((slot, index) => units(after.assets[index] - before.assets[index], slot.decimals)).join(" "),
      expected,
    );
    faucets = await fetchFaucets(program, basket.vault.address, basket.mints.map((info) => info.mint), user);
  } else {
    console.log(`faucet  ${label}  이미 받은 지갑이라 건너뛴다`);
  }
  check(`${label} faucet 받음 표시`, faucets.filter((faucet) => faucet?.open).map((faucet) => String(faucet?.claimed)).join(","), open.map(() => "true").join(","));
}

async function usd(program: StapleProgram, admin: PublicKey) {
  console.log("\n== staple-usd ==");
  let basket = await load(program, admin);
  const { vault } = basket;
  check("이름과 단위", `${vault.name} ${vault.numeraire}`, "staple-usd usd");
  check("자산, 랜딩처, 포지션 수", `${vault.assets.length} ${vault.venues.length} ${vault.positions.length}`, "4 3 4");
  check("랜딩처 장부를 읽음", String(basket.books.length), "4");
  const nav = await simulateNav(program, vault);
  console.log(`NAV     ${units(nav.navUsd, 6)} USD, staple-usd 1개 ${units(nav.sharePriceUsd, 6)} USD`);

  await claim(program, basket, "staple-usd", "1000.000000 1000.000000 1000.000000 200.000000");

  const user = program.provider.publicKey!;
  basket = await load(program, admin);
  const wallet = await fetchHoldings(connection, user, basket.mints, basket.vault.shareMint);
  const amount = wallet.assets[0] < parseUnits("1000", 6) ? wallet.assets[0] : parseUnits("1000", 6);
  check("예치할 mUSDC가 있다", String(amount > 0n), "true");
  const preview = expectedShares(basket.vault, assetValue(amount, basket.vault.assets[0].price, 6), liveRates(basket.vault, basket.books));
  const depositSig = await deposit(program, basket.vault, basket.mints[0], amount, preview);
  console.log(`예치    ${units(amount, 6)} mUSDC  ${explorer(depositSig)}`);
  const afterDeposit = await fetchHoldings(connection, user, basket.mints, basket.vault.shareMint);
  check("예치로 받은 staple-usd = 미리보기", units(afterDeposit.staple - wallet.staple, SHARE_DECIMALS), units(preview, SHARE_DECIMALS));

  basket = await load(program, admin);
  let plan = planRedeem(basket.vault, basket.books, parseUnits("100", SHARE_DECIMALS), await chainNow());
  check("100 상환 경로", describe(plan, basket.vault), "버퍼만");
  if (!plan.block) await redeemAndCompare("100 staple-usd(버퍼)", basket, plan);

  basket = await load(program, admin);
  const left = (await fetchHoldings(connection, user, basket.mints, basket.vault.shareMint)).staple;
  plan = planRedeem(basket.vault, basket.books, left, await chainNow());
  const withdraws = plan.legs.filter((leg) => leg.withdrawAmount > 0n && leg.inKindUnits === 0n).length;
  console.log(`계획    남은 ${units(left, SHARE_DECIMALS)} staple-usd: ${describe(plan, basket.vault)}`);
  check("남은 지분 상환에 랜딩처 출금 leg", String(!plan.block && withdraws > 0 && plan.legs.every((leg) => leg.inKindUnits === 0n)), "true");
  if (!plan.block) await redeemAndCompare(`${units(left, SHARE_DECIMALS)} staple-usd(랜딩처 출금 포함)`, basket, plan);
}

async function solBasket(program: StapleProgram, admin: PublicKey) {
  console.log("\n== staple-sol ==");
  let basket = await load(program, admin);
  check("이름과 단위", `${basket.vault.name} ${basket.vault.numeraire}`, "staple-sol sol");
  check("자산 수, 첫 자산 wSOL", `${basket.vault.assets.length} ${basket.vault.assets[0].mint.equals(NATIVE_MINT)}`, "4 true");
  const nav = await simulateNav(program, basket.vault);
  console.log(`NAV     ${units(nav.navUsd, 6)} SOL, staple-sol 1개 ${units(nav.sharePriceUsd, 6)} SOL`);

  await claim(program, basket, "staple-sol", "0.000000000 0.500000000 0.500000000 0.500000000");

  const user = program.provider.publicKey!;
  basket = await load(program, admin);
  const before = await fetchHoldings(connection, user, basket.mints, basket.vault.shareMint);
  const amount = parseUnits("0.1", 9);
  const preview = expectedShares(basket.vault, assetValue(amount, basket.vault.assets[0].price, 9));
  const depositSig = await deposit(program, basket.vault, basket.mints[0], amount, preview);
  console.log(`예치    SOL 0.1을 wSOL로 감싸 예치  ${explorer(depositSig)}`);
  const afterDeposit = await fetchHoldings(connection, user, basket.mints, basket.vault.shareMint);
  const received = afterDeposit.staple - before.staple;
  check("예치로 받은 staple-sol = 미리보기", units(received, SHARE_DECIMALS), units(preview, SHARE_DECIMALS));

  basket = await load(program, admin);
  const shares = received / 2n;
  const payout = expectedRedeem(basket.vault, shares);
  const redeemSig = await redeem(program, basket.vault, basket.mints, shares, payout);
  console.log(`상환    ${units(shares, SHARE_DECIMALS)} staple-sol  ${explorer(redeemSig)}`);
  const afterRedeem = await fetchHoldings(connection, user, basket.mints, basket.vault.shareMint);
  check(
    "상환으로 받은 자산 = 미리보기",
    basket.vault.assets.map((slot, index) => units(afterRedeem.assets[index] - afterDeposit.assets[index], slot.decimals)).join(" "),
    basket.vault.assets.map((slot, index) => units(payout[index], slot.decimals)).join(" "),
  );
}

async function main() {
  const deployment = JSON.parse(readFileSync(DEPLOYMENT_PATH, "utf8")) as { baskets?: { name: string; admin: string }[] };
  const adminOf = (name: string) => {
    const entry = deployment.baskets?.find((basket) => basket.name === name);
    if (!entry) throw new Error(`배포 기록에 ${name}이 없다. 먼저 yarn devnet:baskets`);
    return new PublicKey(entry.admin);
  };
  const user = loadKeypair(USER_PATH);
  const program = makeProgram(connection, keypairWallet(user));
  console.log(`RPC     ${RPC_URL}`);
  console.log(`사용자  ${user.publicKey.toBase58()}`);
  const balance = await connection.getBalance(user.publicKey, "confirmed");
  if (balance < 0.25 * LAMPORTS_PER_SOL) {
    const funder = loadKeypair(FUNDER_PATH);
    const lamports = Math.round(0.4 * LAMPORTS_PER_SOL) - balance;
    const signature = await sendAndConfirmTransaction(
      connection,
      new Transaction().add(SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: user.publicKey, lamports })),
      [funder],
      { commitment: "confirmed" },
    );
    console.log(`SOL     배포 지갑이 ${(lamports / LAMPORTS_PER_SOL).toFixed(9)} SOL 보냄  ${explorer(signature)}`);
  }

  await usd(program, adminOf("staple-usd"));
  await solBasket(program, adminOf("staple-sol"));
  console.log(failures === 0 ? "\n모두 통과" : `\n실패 ${failures}개`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  const explained = explainError(error);
  console.error(`실패: ${explained.title}. ${explained.detail}`);
  if (explained.logs) console.error(explained.logs.join("\n"));
  process.exit(1);
});

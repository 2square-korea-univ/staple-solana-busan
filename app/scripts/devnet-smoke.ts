// devnet 시연 금고에 사용자 지갑으로 faucet 받기, 예치, 상환을 한 번씩 해 본다.
// 웹 앱의 버튼이 부르는 함수(src/lib)와 같은 함수를 쓴다.
//
//   cd app && yarn devnet:smoke
//
// 환경변수
//   STPL_DEVNET_USER_KEYPAIR  시험 사용자. 기본 ~/.config/solana/stpl-hackathon/devnet-user.json
//   STPL_DEVNET_KEYPAIR       관리자. 사용자 SOL이 0.02 미만이면 여기서 0.05 SOL을 보낸다.
//                             기본 ~/.config/solana/stpl-hackathon/devnet-admin.json
//   STPL_RPC_URL              기본 https://api.devnet.solana.com
//
// 키 파일 내용은 읽기만 하고 출력하지 않는다.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { explainError } from "../src/lib/errors";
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
} from "../src/lib/vault";
import { SHARE_DECIMALS, assetValue, expectedRedeem, expectedShares, formatUnits, parseUnits } from "../src/lib/staple";
import deployment from "../src/deployments/devnet.json";

const RPC_URL = process.env.STPL_RPC_URL ?? "https://api.devnet.solana.com";
const keyDir = join(homedir(), ".config/solana/stpl-hackathon");
const USER_PATH = process.env.STPL_DEVNET_USER_KEYPAIR ?? join(keyDir, "devnet-user.json");
const ADMIN_PATH = process.env.STPL_DEVNET_KEYPAIR ?? join(keyDir, "devnet-admin.json");

const connection = new Connection(RPC_URL, "confirmed");
const explorer = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
const loadKeypair = (path: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));

let failures = 0;
function check(label: string, actual: string, expected: string) {
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}: ${actual}${ok ? "" : ` (기대 ${expected})`}`);
}

async function main() {
  if (!deployment.vaultAdmin || !deployment.vault) throw new Error("src/deployments/devnet.json에 금고가 없다. 먼저 yarn devnet:init");
  const user = loadKeypair(USER_PATH);
  const program = makeProgram(connection, keypairWallet(user));
  const admin = new PublicKey(deployment.vaultAdmin);
  console.log(`RPC     ${RPC_URL}`);
  console.log(`사용자  ${user.publicKey.toBase58()}`);

  if ((await connection.getBalance(user.publicKey)) < 0.02 * LAMPORTS_PER_SOL) {
    const funder = loadKeypair(ADMIN_PATH);
    const signature = await sendAndConfirmTransaction(
      connection,
      new Transaction().add(
        SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: user.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL }),
      ),
      [funder],
      { commitment: "confirmed" },
    );
    console.log(`SOL     관리자가 0.05 SOL 보냄  ${explorer(signature)}`);
  }

  let vault = (await fetchVault(program, admin))!;
  // 이름 필드가 생기기 전에 만든 금고다. 화면이 제목과 관리자 탭을 이 이름으로 고른다.
  check("시연 금고 이름", vault.name, "STAPLE");
  const infos = await fetchMintInfos(connection, vault.assets.map((slot) => slot.mint));
  const mints = infos.map((info) => info.mint);
  const navBefore = await simulateNav(program, vault);
  console.log(`NAV     ${formatUnits(navBefore.navUsd, 6)} USD (시작)`);

  // 1. faucet
  let faucets = await fetchFaucets(program, vault.address, mints, user.publicKey);
  check("faucet 열림", faucets.map((f) => String(f.open)).join(","), "true,true");
  if (faucets.some((f) => f.open && f.claimed === false)) {
    const before = await fetchHoldings(connection, user.publicKey, infos, null);
    const signature = await claimFaucets(program, infos, faucets);
    console.log(`faucet  ${explorer(signature)}`);
    const after = await fetchHoldings(connection, user.publicKey, infos, null);
    check("faucet mUSDC", formatUnits(after.assets[0] - before.assets[0], 6), "1000.000000");
    check("faucet BPLR", formatUnits(after.assets[1] - before.assets[1], 9), "100.000000000");
    faucets = await fetchFaucets(program, vault.address, mints, user.publicKey);
  } else {
    console.log("faucet  이미 받은 지갑이라 건너뛴다");
  }
  check("faucet 받음 표시", faucets.map((f) => String(f.claimed)).join(","), "true,true");
  try {
    await claimFaucets(program, infos, faucets.map((f) => ({ ...f, claimed: false })));
    check("faucet 두 번째", "통과", "거절");
  } catch (error) {
    check("faucet 두 번째", explainError(error).title, "이미 받음");
  }

  // 2. 예치 100 mUSDC
  const amount = parseUnits("100", 6);
  const preview = expectedShares(vault, assetValue(amount, vault.assets[0].price, 6));
  const holdingsBefore = await fetchHoldings(connection, user.publicKey, infos, vault.shareMint);
  const depositSig = await deposit(program, vault, infos[0], amount, preview);
  console.log(`예치    100 mUSDC  ${explorer(depositSig)}`);
  const afterDeposit = await fetchHoldings(connection, user.publicKey, infos, vault.shareMint);
  const received = afterDeposit.staple - holdingsBefore.staple;
  check("예치 받은 STAPLE = 미리보기", formatUnits(received, SHARE_DECIMALS), formatUnits(preview, SHARE_DECIMALS));

  // 3. 받은 STAPLE의 절반 상환
  vault = (await fetchVault(program, admin))!;
  const shares = received / 2n;
  const payout = expectedRedeem(vault, shares);
  const redeemSig = await redeem(program, vault, infos, shares, payout);
  console.log(`상환    ${formatUnits(shares, SHARE_DECIMALS)} STAPLE  ${explorer(redeemSig)}`);
  const afterRedeem = await fetchHoldings(connection, user.publicKey, infos, vault.shareMint);
  check("상환 mUSDC = 미리보기", formatUnits(afterRedeem.assets[0] - afterDeposit.assets[0], 6), formatUnits(payout[0], 6));
  check("상환 BPLR = 미리보기", formatUnits(afterRedeem.assets[1] - afterDeposit.assets[1], 9), formatUnits(payout[1], 9));

  vault = (await fetchVault(program, admin))!;
  const navAfter = await simulateNav(program, vault);
  console.log(`NAV     ${formatUnits(navAfter.navUsd, 6)} USD (끝), STAPLE 1개 ${formatUnits(navAfter.sharePriceUsd, 6)} USD`);
  console.log(failures === 0 ? "\n모두 통과" : `\n실패 ${failures}개`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  const explained = explainError(error);
  console.error(`실패: ${explained.title}. ${explained.detail}`);
  if (explained.logs) console.error(explained.logs.join("\n"));
  process.exit(1);
});

// devnet에 staple-usd와 staple-sol 시연 바스켓을 만든다. 이미 있으면 만들지 않고 배포 기록만 맞춘다.
//
//   bash app/scripts/devnet-deploy.sh                            # STAPLE 업그레이드
//   STPL_PROGRAM=mock_ctoken_lending bash app/scripts/devnet-deploy.sh
//   STPL_PROGRAM=mock_share_lending bash app/scripts/devnet-deploy.sh
//   cd app && yarn devnet:baskets                                # 이 파일
//
// 하는 일
// 1. 바스켓마다 관리자 키를 만든다(이미 있으면 그대로 쓴다). 관리자가 배분 담당이자 모의 랜딩처 운영자다.
// 2. 배포 지갑이 관리자 키에 만들 비용만큼 SOL을 보낸다. devnet RPC는 에어드롭을 막는다.
// 3. 로컬 데모와 같은 `createUsdBasket`, `createSolBasket`을 부른다. 가격 유효 시간은 90일,
//    staple-sol의 wSOL 시드는 1 SOL이다(실제 잔액에서 나간다). LST 시드와 faucet 양도 같은 비율로 줄어든다.
//    만들다 끊긴 금고는 체인을 읽어 이어 간다. 배분까지 끝났으면 주소 조회 테이블만 만들고 기록한다.
//    그 앞에서 끊겼으면 관리자 키를 `.abandoned-<시각>.json`으로 옆에 치우고 새 키로 다시 만든다.
// 4. 남은 SOL은 0.02만 남기고 배포 지갑으로 돌려보낸다.
// 5. 공개 주소를 src/deployments/devnet.json의 `baskets`에 쓴다. 웹 앱의 금고 고르기가 이 목록을 보여 준다.
//
// 환경변수
//   STPL_DEVNET_KEYPAIR    배포 지갑(송금하는 쪽). 기본 ~/.config/solana/stpl-hackathon/devnet-admin.json
//   STPL_BASKET_KEY_DIR    바스켓 관리자 키를 두는 곳. 기본 ~/.config/solana/stpl-hackathon
//   STPL_DEPLOYMENT_FILE   배포 기록 파일. 기본 src/deployments/devnet.json
//   STPL_RPC_URL           기본 https://api.devnet.solana.com
//
// 키 파일 내용은 읽고 쓰기만 하고 출력하지 않는다.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import {
  CTOKEN_PROGRAM_ID,
  SHARE_PROGRAM_ID,
  SOL_ASSETS,
  USD_ASSETS,
  basketTableAddresses,
  createLookupTable,
  createSolBasket,
  createUsdBasket,
  fetchVenueBooks,
  findBasketTable,
  type BasketReport,
} from "../src/lib/baskets";
import { explainError } from "../src/lib/errors";
import { fetchMintInfos, fetchVault, keypairWallet, makeProgram, programDeployed } from "../src/lib/vault";
import { vaultPda } from "../src/lib/staple";

const RPC_URL = process.env.STPL_RPC_URL ?? "https://api.devnet.solana.com";
const keyDir = process.env.STPL_BASKET_KEY_DIR ?? join(homedir(), ".config/solana/stpl-hackathon");
const FUNDER_PATH = process.env.STPL_DEVNET_KEYPAIR ?? join(homedir(), ".config/solana/stpl-hackathon/devnet-admin.json");
const DEPLOYMENT_PATH = process.env.STPL_DEPLOYMENT_FILE ?? fileURLToPath(new URL("../src/deployments/devnet.json", import.meta.url));

/** 가격과 교환비 유효 시간. 가격을 갱신하는 운영자가 없으니 심사 기간을 덮는다. */
const MAX_PRICE_AGE_SECS = 90 * 24 * 60 * 60;
/** staple-sol 시드로 감싸 넣는 SOL. */
const WSOL_SEED = "1";
/**
 * 관리자 키에 미리 보내는 SOL. 계정 임대료와 수수료를 덮는다(남은 것은 돌려받는다).
 * 로컬 validator에서 잰 사용량(임대료 단가가 devnet의 약 2.7배)보다 넉넉하다.
 */
const FUND_SOL: Record<string, number> = { "staple-usd": 0.4, "staple-sol": 0.3 + Number(WSOL_SEED) };
const KEEP_LAMPORTS = 0.02 * LAMPORTS_PER_SOL;

type DeployedBasket = {
  name: string;
  admin: string;
  vault: string;
  assets: { symbol: string; mint: string; tokenProgram: string; faucet: boolean }[];
  lookupTable: string | null;
  maxPriceAgeSecs: number;
  createdAt: string;
};

const connection = new Connection(RPC_URL, "confirmed");
const sol = (lamports: number) => (lamports / LAMPORTS_PER_SOL).toFixed(9);
const loadKeypair = (path: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));

const keyPath = (name: string) => join(keyDir, `devnet-${name}-admin.json`);

/** 관리자 키를 읽거나 새로 만든다. 새로 만들면 0600으로 저장한다. */
function basketKey(name: string): Keypair {
  const path = keyPath(name);
  if (existsSync(path)) return loadKeypair(path);
  const keypair = Keypair.generate();
  writeFileSync(path, JSON.stringify(Array.from(keypair.secretKey)), { mode: 0o600 });
  console.log(`키      ${name} 관리자 키를 새로 만듦 (${keypair.publicKey.toBase58()})`);
  return keypair;
}

async function transfer(from: Keypair, to: PublicKey, lamports: number) {
  return sendAndConfirmTransaction(
    connection,
    new Transaction().add(SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports })),
    [from],
    { commitment: "confirmed" },
  );
}

/** 관리자 키에 남은 SOL을 0.02만 남기고 배포 지갑으로 돌려보낸다. */
async function returnLeft(admin: Keypair, funder: Keypair, name: string) {
  const left = await connection.getBalance(admin.publicKey, "confirmed");
  if (left <= KEEP_LAMPORTS + 5000) return;
  await transfer(admin, funder.publicKey, left - KEEP_LAMPORTS - 5000);
  console.log(`${name}  남은 ${sol(left - KEEP_LAMPORTS - 5000)} SOL을 배포 지갑으로 돌려보냄`);
}

function entryOf(name: string, report: BasketReport): DeployedBasket {
  return {
    name,
    admin: report.admin.toBase58(),
    vault: report.vault.toBase58(),
    assets: report.mints.map((entry) => ({
      symbol: entry.symbol,
      mint: entry.mint.toBase58(),
      tokenProgram: entry.programId.toBase58(),
      faucet: entry.faucet,
    })),
    lookupTable: report.lookupTable?.toBase58() ?? null,
    maxPriceAgeSecs: MAX_PRICE_AGE_SECS,
    createdAt: new Date().toISOString(),
  };
}

/**
 * 만들다 끊긴 금고를 이어 간다. 배분까지 끝났으면(staple-usd는 포지션 4개에 모두 몫이 있음,
 * staple-sol은 자산 4개에 모두 시드가 있음) 체인에서 보고를 만들고, staple-usd는 테이블이 없으면 만든다.
 * 그 앞 단계에서 끊겼으면 null.
 */
async function finishFromChain(name: string, admin: Keypair): Promise<BasketReport | null> {
  const program = makeProgram(connection, keypairWallet(admin));
  const vault = await fetchVault(program, admin.publicKey);
  if (!vault) return null;
  const usd = name === "staple-usd";
  const complete = usd
    ? vault.assets.length === 4 && vault.venues.length === 3 && vault.positions.length === 4 && vault.positions.every((position) => position.units > 0n)
    : vault.assets.length === 4 && vault.assets.every((slot) => slot.balance > 0n);
  if (!complete) return null;
  const infos = await fetchMintInfos(connection, vault.assets.map((slot) => slot.mint));
  const symbols = usd ? USD_ASSETS.map((asset) => asset.symbol) : ["wSOL", ...SOL_ASSETS.map((asset) => asset.symbol)];
  let lookupTable: PublicKey | null = null;
  if (usd) {
    const books = await fetchVenueBooks(connection, vault);
    const needed = basketTableAddresses(program.programId, vault, books);
    const table = (await findBasketTable(connection, vault, needed)) ?? (await createLookupTable(program.provider as AnchorProvider, needed));
    lookupTable = table.key;
  }
  return {
    admin: admin.publicKey,
    vault: vault.address,
    mints: infos.map((info, index) => ({ mint: info.mint, symbol: symbols[index], programId: info.programId, faucet: usd || index > 0 })),
    lookupTable,
  };
}

async function main() {
  const funder = loadKeypair(FUNDER_PATH);
  const program = makeProgram(connection, keypairWallet(funder));
  console.log(`RPC     ${RPC_URL}`);
  console.log(`프로그램 ${program.programId.toBase58()}, 모의 랜딩처 ${CTOKEN_PROGRAM_ID.toBase58()}, ${SHARE_PROGRAM_ID.toBase58()}`);
  for (const id of [program.programId, CTOKEN_PROGRAM_ID, SHARE_PROGRAM_ID]) {
    if (!(await programDeployed(connection, id))) throw new Error(`${id.toBase58()} 프로그램이 없다. devnet-deploy.sh를 먼저 돌린다`);
  }

  const deployment = JSON.parse(readFileSync(DEPLOYMENT_PATH, "utf8")) as { baskets?: DeployedBasket[] } & Record<string, unknown>;
  const recorded = new Map((deployment.baskets ?? []).map((entry) => [entry.name, entry]));
  const startBalance = await connection.getBalance(funder.publicKey, "confirmed");
  console.log(`배포 지갑 ${funder.publicKey.toBase58()} ${sol(startBalance)} SOL`);

  const specs = [
    { name: "staple-usd", create: createUsdBasket },
    { name: "staple-sol", create: createSolBasket },
  ];
  for (const spec of specs) {
    let admin = basketKey(spec.name);
    if (await fetchVault(program, admin.publicKey)) {
      const entry = recorded.get(spec.name);
      if (entry?.admin === admin.publicKey.toBase58()) {
        console.log(`${spec.name}  이미 있음 ${entry.vault}`);
        continue;
      }
      const finished = await finishFromChain(spec.name, admin);
      if (finished) {
        console.log(`${spec.name}  끊긴 금고 ${finished.vault.toBase58()}를 이어서 마침`);
        recorded.set(spec.name, entryOf(spec.name, finished));
        deployment.baskets = specs.map((item) => recorded.get(item.name)).filter((entry): entry is DeployedBasket => Boolean(entry));
        writeFileSync(DEPLOYMENT_PATH, `${JSON.stringify(deployment, null, 2)}\n`);
        await returnLeft(admin, funder, spec.name);
        continue;
      }
      // 배분 전에 끊긴 금고. 남은 SOL을 돌려받고 키를 옆으로 치운 뒤 새 키로 다시 만든다.
      const left = await connection.getBalance(admin.publicKey, "confirmed");
      if (left > 5000) await transfer(admin, funder.publicKey, left - 5000);
      const aside = keyPath(spec.name).replace(/\.json$/, `.abandoned-${Date.now()}.json`);
      renameSync(keyPath(spec.name), aside);
      console.log(`${spec.name}  끝나지 않은 금고 ${vaultPda(program.programId, admin.publicKey).toBase58()}의 키를 ${aside}로 치움`);
      admin = basketKey(spec.name);
    }
    const want = Math.round(FUND_SOL[spec.name] * LAMPORTS_PER_SOL);
    const have = await connection.getBalance(admin.publicKey, "confirmed");
    if (have < want) {
      await transfer(funder, admin.publicKey, want - have);
      console.log(`${spec.name}  관리자 ${admin.publicKey.toBase58()}에 ${sol(want - have)} SOL 보냄`);
    }
    const funded = await connection.getBalance(admin.publicKey, "confirmed");
    const report = await spec.create(connection, program.programId, admin, (text) => console.log(`${spec.name}  ${text}`), {
      maxPriceAgeSecs: MAX_PRICE_AGE_SECS,
      airdrop: false,
      wsolSeed: WSOL_SEED,
    });
    const used = funded - (await connection.getBalance(admin.publicKey, "confirmed"));
    console.log(`${spec.name}  만듦 금고 ${report.vault.toBase58()}, 관리자 키가 쓴 SOL ${sol(used)} (시드 포함)`);
    recorded.set(spec.name, entryOf(spec.name, report));
    deployment.baskets = specs.map((item) => recorded.get(item.name)).filter((entry): entry is DeployedBasket => Boolean(entry));
    writeFileSync(DEPLOYMENT_PATH, `${JSON.stringify(deployment, null, 2)}\n`);
    await returnLeft(admin, funder, spec.name);
  }

  const endBalance = await connection.getBalance(funder.publicKey, "confirmed");
  console.log(`배포 지갑 ${sol(endBalance)} SOL (이번에 쓴 SOL ${sol(startBalance - endBalance)})`);
  console.log(`배포 기록 ${DEPLOYMENT_PATH}`);
}

main().catch((error) => {
  const explained = explainError(error);
  console.error(`실패: ${explained.title}. ${explained.detail}`);
  if (explained.logs) console.error(explained.logs.join("\n"));
  process.exit(1);
});

// devnet 시연 금고를 만든다. 이미 있으면 만들지 않고 상태만 읽어 배포 기록을 갱신한다.
//
//   bash app/scripts/devnet-deploy.sh     # 프로그램 배포가 먼저다
//   cd app && yarn devnet:init            # 이 파일
//
// 하는 일
// 1. 모의 자산 mUSDC(SPL Token)와 BPLR(Token-2022, 온체인 메타데이터)를 만든다.
//    시드 예치에 쓸 만큼만 관리자에게 먼저 발행하고, 발행 권한을 faucet PDA로 넘긴다.
// 2. 금고 생성, 자산 등록(가격 포함), faucet 열기를 트랜잭션 하나로 한다.
// 3. 관리자가 1,000 mUSDC와 60 BPLR를 예치한다(시연 기록과 같은 금고 모양, NAV 1,600 USD).
// 4. 공개 주소를 src/deployments/devnet.json에 쓴다. 웹 앱이 이 파일로 금고와 자산 기호를 찾는다.
//
// 환경변수
//   STPL_DEVNET_KEYPAIR  금고 관리자이자 수수료 납부자. 기본 ~/.config/solana/stpl-hackathon/devnet-admin.json
//   STPL_RPC_URL         기본 https://api.devnet.solana.com
//
// 키 파일 내용은 읽기만 하고 출력하지 않는다.

import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { explainError } from "../src/lib/errors";
import {
  DEMO_ASSETS,
  createMockMint,
  deposit,
  fetchFaucets,
  fetchMintInfos,
  fetchVault,
  initializeVault,
  keypairWallet,
  makeProgram,
  programDeployed,
  simulateNav,
} from "../src/lib/vault";
import { assetValue, expectedShares, formatUnits, parseUnits, vaultPda } from "../src/lib/staple";

const RPC_URL = process.env.STPL_RPC_URL ?? "https://api.devnet.solana.com";
const KEYPAIR_PATH =
  process.env.STPL_DEVNET_KEYPAIR ?? join(homedir(), ".config/solana/stpl-hackathon/devnet-admin.json");
const DEPLOYMENT_PATH = new URL("../src/deployments/devnet.json", import.meta.url);

/** 가격 유효 시간. devnet 금고는 운영자가 가격을 자주 갱신하지 않으므로 심사 기간을 넉넉히 덮는다. */
const MAX_PRICE_AGE_SECS = 90 * 24 * 60 * 60;
/** 관리자가 시드로 예치하는 수량. 시연 기록의 투자자 A, B와 같다. */
const SEED: Record<string, string> = { mUSDC: "1000", BPLR: "60" };

const connection = new Connection(RPC_URL, "confirmed");
const explorer = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;

function loadKeypair(path: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

async function main() {
  const admin = loadKeypair(KEYPAIR_PATH);
  const program = makeProgram(connection, keypairWallet(admin));
  console.log(`RPC        ${RPC_URL}`);
  console.log(`프로그램   ${program.programId.toBase58()}`);
  console.log(`관리자     ${admin.publicKey.toBase58()} (잔액 ${(await connection.getBalance(admin.publicKey)) / LAMPORTS_PER_SOL} SOL)`);
  if (!(await programDeployed(connection, program.programId))) {
    throw new Error("프로그램이 devnet에 없다. 먼저 bash app/scripts/devnet-deploy.sh");
  }

  const vaultAddress = vaultPda(program.programId, admin.publicKey);
  const transactions: { label: string; signature: string }[] = [];
  let vault = await fetchVault(program, admin.publicKey);
  if (vault) {
    console.log(`금고가 이미 있다: ${vaultAddress.toBase58()}. 만들지 않고 기록만 갱신한다.`);
  } else {
    const mints: PublicKey[] = [];
    for (const asset of DEMO_ASSETS) {
      const mint = await createMockMint(connection, admin, asset, {
        faucet: { programId: program.programId, vault: vaultAddress },
        seed: { owner: admin.publicKey, amount: parseUnits(SEED[asset.symbol], asset.decimals) },
      });
      console.log(`모의 자산   ${asset.symbol} ${mint.toBase58()}`);
      mints.push(mint);
    }
    const created = await initializeVault(
      program,
      MAX_PRICE_AGE_SECS,
      DEMO_ASSETS.map((asset, index) => ({ ...asset, mint: mints[index], faucetGrant: asset.grant })),
    );
    transactions.push({ label: "금고 생성, 자산 등록, faucet 열기", signature: created });
    console.log(`금고 생성   ${explorer(created)}`);

    const infos = await fetchMintInfos(connection, mints);
    for (const [index, asset] of DEMO_ASSETS.entries()) {
      vault = (await fetchVault(program, admin.publicKey))!;
      const amount = parseUnits(SEED[asset.symbol], asset.decimals);
      const preview = expectedShares(vault, assetValue(amount, vault.assets[index].price, asset.decimals));
      const signature = await deposit(program, vault, infos[index], amount, preview);
      transactions.push({ label: `시드 예치 ${SEED[asset.symbol]} ${asset.symbol}`, signature });
      console.log(`시드 예치   ${SEED[asset.symbol]} ${asset.symbol}  ${explorer(signature)}`);
    }
  }

  vault = (await fetchVault(program, admin.publicKey))!;
  const infos = await fetchMintInfos(connection, vault.assets.map((slot) => slot.mint));
  const faucets = await fetchFaucets(program, vault.address, infos.map((info) => info.mint), null);
  const nav = await simulateNav(program, vault);

  const previous = JSON.parse(readFileSync(DEPLOYMENT_PATH, "utf8"));
  const record = {
    cluster: "devnet",
    programId: program.programId.toBase58(),
    vaultAdmin: admin.publicKey.toBase58(),
    vault: vault.address.toBase58(),
    shareMint: vault.shareMint.toBase58(),
    maxPriceAgeSecs: vault.maxPriceAgeSecs,
    assets: vault.assets.map((slot, index) => ({
      symbol: infos[index].symbol ?? DEMO_ASSETS[index]?.symbol ?? `ASSET${index + 1}`,
      mint: slot.mint.toBase58(),
      tokenProgram: infos[index].programId.toBase58(),
      faucet: faucets[index].address.toBase58(),
      faucetAmount: formatUnits(faucets[index].amountPerClaim, slot.decimals),
    })),
    initializedAt: transactions.length ? new Date().toISOString() : previous.initializedAt,
    initTransactions: transactions.length ? transactions : previous.initTransactions ?? [],
  };
  writeFileSync(DEPLOYMENT_PATH, JSON.stringify(record, null, 2) + "\n");

  console.log(`\n금고       ${record.vault}`);
  for (const asset of record.assets) console.log(`자산       ${asset.symbol} ${asset.mint} (faucet ${asset.faucetAmount})`);
  console.log(`NAV        ${formatUnits(nav.navUsd, 6)} USD, 지분 ${formatUnits(nav.totalShares, 6)}, STAPLE 1개 ${formatUnits(nav.sharePriceUsd, 6)} USD`);
  console.log(`기록       src/deployments/devnet.json`);
  console.log(`남은 잔액  ${(await connection.getBalance(admin.publicKey)) / LAMPORTS_PER_SOL} SOL`);
}

main().catch((error) => {
  const explained = explainError(error);
  console.error(`실패: ${explained.title}. ${explained.detail}`);
  if (explained.logs) console.error(explained.logs.join("\n"));
  process.exit(1);
});

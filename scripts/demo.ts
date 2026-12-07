// STAPLE 금고 시연: 자산 발행 → 금고 생성 → 자산 등록 → 예치 → NAV → 한도 거절 →
// 가격 갱신 → 상환 → 권한 거절.
//
// 실행은 `scripts/demo-local.sh`가 한다(로컬 validator를 띄우고 프로그램을 배포한 뒤 이 파일을 부른다).
// 직접 부를 때:
//   STPL_RPC_URL=http://127.0.0.1:8899 STPL_WALLET=<지갑 키 파일> yarn demo
//
// 환경변수
//   STPL_RPC_URL      RPC 주소. 기본 http://127.0.0.1:8899
//   STPL_WALLET       수수료와 계정 생성비를 내는 지갑 키 파일. 기본 ~/.config/solana/id.json
//   STPL_DEMO_LOG     결과 기록 파일(Markdown). 기본 hackathon/demo-log.md
//   STPL_DEMO_PAUSE   1이면 단계마다 Enter를 기다린다(영상 녹화용)
//
// 금고 운영사와 투자자 두 명은 실행할 때마다 새 키로 만든다. 그래서 여러 번 돌려도 서로 겹치지 않는다.

import * as anchor from "@anchor-lang/core";
import { AnchorError, Program } from "@anchor-lang/core";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  ExtensionType,
  LENGTH_SIZE,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TYPE_SIZE,
  createAssociatedTokenAccountIdempotent,
  createInitializeMetadataPointerInstruction,
  createInitializeMintInstruction,
  createMint,
  getAccount,
  getAssociatedTokenAddressSync,
  getMintLen,
  getTokenMetadata,
  mintTo,
} from "@solana/spl-token";
import {
  TokenMetadata,
  createInitializeInstruction,
  createUpdateFieldInstruction,
  pack,
} from "@solana/spl-token-metadata";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as readline from "readline";
import type { StapleVault } from "../target/types/staple_vault";
import {
  SHARE_DECIMALS,
  VALUE_DECIMALS,
  VaultAccount,
  big,
  bn,
  expectedRedeem,
  formatUnits,
  parseUnits,
  redeemAccounts,
  reservePda,
  shareMintPda,
  vaultPda,
} from "../client/staple";

const RPC_URL = process.env.STPL_RPC_URL ?? "http://127.0.0.1:8899";
const WALLET_PATH =
  process.env.STPL_WALLET ??
  path.join(os.homedir(), ".config", "solana", "id.json");
const LOG_PATH =
  process.env.STPL_DEMO_LOG ??
  path.join(__dirname, "..", "hackathon", "demo-log.md");
const PAUSE = process.env.STPL_DEMO_PAUSE === "1";

const USDC_DECIMALS = 6;
const BPLR_DECIMALS = 9;
const price = (usd: string) => parseUnits(usd, 8);

type Asset = {
  symbol: string;
  mint: PublicKey;
  programId: PublicKey;
  decimals: number;
};
type Step = {
  title: string;
  signature?: string;
  computeUnits?: number;
  feeLamports?: number;
  programLogs: string[];
  notes: string[];
};

const steps: Step[] = [];
let current: Step;

function say(text: string): void {
  console.log(text);
  current?.notes.push(text);
}

async function step(title: string): Promise<void> {
  if (PAUSE && steps.length > 0) {
    const prompt = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    await new Promise<void>((resolve) =>
      prompt.question("  (Enter로 다음 단계) ", () => resolve())
    );
    prompt.close();
  }
  current = { title, programLogs: [], notes: [] };
  steps.push(current);
  console.log(`\n=== ${steps.length}. ${title} ===`);
}

async function main(): Promise<void> {
  const payer = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_PATH, "utf8")))
  );
  const connection = new Connection(RPC_URL, "confirmed");
  const provider = new anchor.AnchorProvider(
    connection,
    new anchor.Wallet(payer),
    {
      commitment: "confirmed",
      preflightCommitment: "confirmed",
    }
  );
  anchor.setProvider(provider);

  const idlPath = path.join(
    __dirname,
    "..",
    "target",
    "idl",
    "staple_vault.json"
  );
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf8")) as StapleVault;
  const program = new Program<StapleVault>(idl, provider);

  const operator = Keypair.generate(); // 금고 운영사(관리자)
  const investorA = Keypair.generate();
  const investorB = Keypair.generate();
  const vault = vaultPda(program.programId, operator.publicKey);
  const shareMint = shareMintPda(program.programId, vault);
  const staple: Asset = {
    symbol: "STAPLE",
    mint: shareMint,
    programId: TOKEN_PROGRAM_ID,
    decimals: SHARE_DECIMALS,
  };

  // ------------------------------------------------------------ helpers

  /** 트랜잭션 결과에서 수수료, 연산량, 이 프로그램의 로그를 읽어 현재 단계에 붙인다. */
  async function record(signature: string): Promise<void> {
    current.signature = signature;
    const result = await connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    current.computeUnits = result?.meta?.computeUnitsConsumed ?? undefined;
    current.feeLamports = result?.meta?.fee ?? undefined;
    current.programLogs = (result?.meta?.logMessages ?? []).filter((line) =>
      line.startsWith("Program log: Instruction:")
    );
    console.log(`  tx ${signature}`);
  }

  const ataOf = (asset: Asset, owner: PublicKey) =>
    getAssociatedTokenAddressSync(asset.mint, owner, true, asset.programId);

  const openAta = (asset: Asset, owner: PublicKey) =>
    createAssociatedTokenAccountIdempotent(
      connection,
      payer,
      asset.mint,
      owner,
      undefined,
      asset.programId
    );

  async function balance(asset: Asset, owner: PublicKey): Promise<bigint> {
    return (
      await getAccount(
        connection,
        ataOf(asset, owner),
        undefined,
        asset.programId
      )
    ).amount;
  }

  const show = (amount: bigint, asset: Asset) =>
    `${formatUnits(amount, asset.decimals)} ${asset.symbol}`;
  const usd = (value: bigint) => `${formatUnits(value, VALUE_DECIMALS)} USD`;

  async function printNav(assets: Asset[]): Promise<VaultAccount> {
    const view = await program.methods.nav().accountsPartial({ vault }).view();
    const state = await program.account.vault.fetch(vault);
    say(
      `  NAV ${usd(big(view.navUsd))} | 지분 총량 ${formatUnits(
        big(view.totalShares),
        SHARE_DECIMALS
      )} STAPLE | STAPLE 1개 = ${usd(big(view.sharePriceUsd))}`
    );
    for (const [index, slot] of state.assets.entries()) {
      say(
        `    슬롯 ${index} ${assets[index].symbol}${
          slot.isRwa ? " (RWA)" : ""
        }: 수량 ${formatUnits(
          big(slot.balance),
          slot.decimals
        )}, 가격 ${formatUnits(big(slot.price), 8)} USD, 비중 한도 ${
          slot.maxWeightBps / 100
        }%`
      );
    }
    return state;
  }

  async function deposit(
    user: Keypair,
    asset: Asset,
    amount: bigint
  ): Promise<string> {
    return program.methods
      .deposit(bn(amount), bn(0n))
      .accountsPartial({
        user: user.publicKey,
        vault,
        assetMint: asset.mint,
        reserve: reservePda(program.programId, vault, asset.mint),
        userAsset: ataOf(asset, user.publicKey),
        shareMint,
        userShare: ataOf(staple, user.publicKey),
        assetTokenProgram: asset.programId,
        shareTokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([user])
      .rpc();
  }

  /** 거절돼야 하는 호출을 보내고 오류 이름을 돌려준다. 성공하면 시연을 멈춘다. */
  async function expectRejected(action: Promise<unknown>): Promise<string> {
    try {
      await action;
    } catch (error) {
      if (error instanceof AnchorError) {
        return `${error.error.errorCode.code} (${error.error.errorMessage})`;
      }
      throw error;
    }
    throw new Error("거절돼야 하는 트랜잭션이 통과했다");
  }

  // -------------------------------------------------------------- start

  console.log("STAPLE 금고 시연 (Solana)");
  console.log(`  RPC       ${RPC_URL}`);
  console.log(`  프로그램  ${program.programId.toBase58()}`);
  const version = await connection.getVersion();
  const genesis = await connection.getGenesisHash();
  const payerBefore = await connection.getBalance(payer.publicKey);

  await step("참여자 준비: 금고 운영사 1, 투자자 2");
  {
    const transaction = new Transaction();
    for (const keypair of [operator, investorA, investorB]) {
      transaction.add(
        SystemProgram.transfer({
          fromPubkey: payer.publicKey,
          toPubkey: keypair.publicKey,
          lamports: 200_000_000,
        })
      );
    }
    await record(
      await sendAndConfirmTransaction(connection, transaction, [payer])
    );
    say(`  운영사   ${operator.publicKey.toBase58()}`);
    say(`  투자자 A ${investorA.publicKey.toBase58()}`);
    say(`  투자자 B ${investorB.publicKey.toBase58()}`);
  }

  await step(
    "모의 자산 발행: mUSDC(SPL Token)와 부산항 물류 매출채권 토큰 BPLR(Token-2022)"
  );
  const usdc: Asset = {
    symbol: "mUSDC",
    mint: await createMint(
      connection,
      payer,
      payer.publicKey,
      null,
      USDC_DECIMALS
    ),
    programId: TOKEN_PROGRAM_ID,
    decimals: USDC_DECIMALS,
  };
  const bplrMint = Keypair.generate();
  {
    const metadata: TokenMetadata = {
      mint: bplrMint.publicKey,
      name: "Busan Port Logistics Receivable (mock)",
      symbol: "BPLR",
      uri: "",
      additionalMetadata: [
        ["asset_class", "trade receivable"],
        ["region", "Busan"],
        ["status", "mock token for demo, no real-world claim"],
      ],
    };
    const mintSpace = getMintLen([ExtensionType.MetadataPointer]);
    const metadataSpace = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
    const lamports = await connection.getMinimumBalanceForRentExemption(
      mintSpace + metadataSpace
    );
    const transaction = new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: bplrMint.publicKey,
        space: mintSpace,
        lamports,
        programId: TOKEN_2022_PROGRAM_ID,
      }),
      createInitializeMetadataPointerInstruction(
        bplrMint.publicKey,
        payer.publicKey,
        bplrMint.publicKey,
        TOKEN_2022_PROGRAM_ID
      ),
      createInitializeMintInstruction(
        bplrMint.publicKey,
        BPLR_DECIMALS,
        payer.publicKey,
        null,
        TOKEN_2022_PROGRAM_ID
      ),
      createInitializeInstruction({
        programId: TOKEN_2022_PROGRAM_ID,
        metadata: bplrMint.publicKey,
        updateAuthority: payer.publicKey,
        mint: bplrMint.publicKey,
        mintAuthority: payer.publicKey,
        name: metadata.name,
        symbol: metadata.symbol,
        uri: metadata.uri,
      }),
      ...metadata.additionalMetadata.map(([field, value]) =>
        createUpdateFieldInstruction({
          programId: TOKEN_2022_PROGRAM_ID,
          metadata: bplrMint.publicKey,
          updateAuthority: payer.publicKey,
          field,
          value,
        })
      )
    );
    await record(
      await sendAndConfirmTransaction(connection, transaction, [
        payer,
        bplrMint,
      ])
    );
  }
  const bplr: Asset = {
    symbol: "BPLR",
    mint: bplrMint.publicKey,
    programId: TOKEN_2022_PROGRAM_ID,
    decimals: BPLR_DECIMALS,
  };
  const assets = [usdc, bplr];
  {
    const onChain = await getTokenMetadata(connection, bplr.mint);
    say(`  mUSDC mint ${usdc.mint.toBase58()} (자릿수 ${USDC_DECIMALS})`);
    say(`  BPLR  mint ${bplr.mint.toBase58()} (자릿수 ${BPLR_DECIMALS})`);
    say(`  BPLR 온체인 메타데이터: ${onChain?.name} / ${onChain?.symbol}`);

    for (const investor of [investorA, investorB]) {
      await openAta(usdc, investor.publicKey);
      await openAta(bplr, investor.publicKey);
    }
    await mintTo(
      connection,
      payer,
      usdc.mint,
      ataOf(usdc, investorA.publicKey),
      payer,
      parseUnits("1000", USDC_DECIMALS)
    );
    await mintTo(
      connection,
      payer,
      bplr.mint,
      ataOf(bplr, investorB.publicKey),
      payer,
      parseUnits("100", BPLR_DECIMALS),
      [],
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    say(`  투자자 A에게 ${show(parseUnits("1000", USDC_DECIMALS), usdc)} 지급`);
    say(`  투자자 B에게 ${show(parseUnits("100", BPLR_DECIMALS), bplr)} 지급`);
  }

  await step("금고 생성 (가격 유효 시간 1시간)");
  await record(
    await program.methods
      .initializeVault(3600)
      .accountsPartial({ admin: operator.publicKey })
      .signers([operator])
      .rpc()
  );
  say(`  금고        ${vault.toBase58()}`);
  say(`  STAPLE mint ${shareMint.toBase58()}`);
  for (const investor of [investorA, investorB]) {
    await openAta(staple, investor.publicKey);
  }

  const register = (
    asset: Asset,
    params: {
      usdPrice: string;
      cap: string;
      maxWeightBps: number;
      isRwa: boolean;
    }
  ) =>
    program.methods
      .registerAsset({
        price: bn(price(params.usdPrice)),
        depositCap: bn(parseUnits(params.cap, asset.decimals)),
        maxWeightBps: params.maxWeightBps,
        pythFeedId: Array(32).fill(0),
        isRwa: params.isRwa,
      })
      .accountsPartial({
        admin: operator.publicKey,
        vault,
        assetMint: asset.mint,
        reserve: reservePda(program.programId, vault, asset.mint),
        tokenProgram: asset.programId,
      })
      .signers([operator])
      .rpc();

  await step("자산 등록: mUSDC (1.00 USD, 한도 1,000,000개, 비중 100%)");
  await record(
    await register(usdc, {
      usdPrice: "1",
      cap: "1000000",
      maxWeightBps: 10_000,
      isRwa: false,
    })
  );

  await step("자산 등록: BPLR (10.00 USD, 한도 50,000개, 비중 40%, RWA 슬롯)");
  await record(
    await register(bplr, {
      usdPrice: "10",
      cap: "50000",
      maxWeightBps: 4_000,
      isRwa: true,
    })
  );
  await printNav(assets);

  await step("투자자 A가 1,000 mUSDC 예치");
  await record(
    await deposit(investorA, usdc, parseUnits("1000", USDC_DECIMALS))
  );
  say(
    `  투자자 A 수령: ${show(
      await balance(staple, investorA.publicKey),
      staple
    )}`
  );
  await printNav(assets);

  await step("투자자 B가 60 BPLR 예치 (600 USD, 예치 뒤 비중 37.5%)");
  await record(await deposit(investorB, bplr, parseUnits("60", BPLR_DECIMALS)));
  say(
    `  투자자 B 수령: ${show(
      await balance(staple, investorB.publicKey),
      staple
    )}`
  );
  await printNav(assets);

  await step(
    "한도 확인: 투자자 B가 BPLR 10개를 더 넣으려 함 (비중 41.2% > 40%)"
  );
  say(
    `  거절됨: ${await expectRejected(
      deposit(investorB, bplr, parseUnits("10", BPLR_DECIMALS))
    )}`
  );

  await step("운영사가 BPLR 가격을 10.00 → 10.25 USD로 갱신");
  await record(
    await program.methods
      .setPrice(bplr.mint, bn(price("10.25")))
      .accountsPartial({ admin: operator.publicKey, vault })
      .signers([operator])
      .rpc()
  );
  const beforeRedeem = await printNav(assets);

  await step("투자자 A가 500 STAPLE 상환 (바스켓 비례)");
  {
    const amount = parseUnits("500", SHARE_DECIMALS);
    const payout = expectedRedeem(beforeRedeem, amount);
    const usdcBefore = await balance(usdc, investorA.publicKey);
    const bplrBefore = await balance(bplr, investorA.publicKey);
    await record(
      await program.methods
        .redeem(bn(amount), payout.map(bn))
        .accountsPartial({
          user: investorA.publicKey,
          vault,
          shareMint,
          userShare: ataOf(staple, investorA.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
          token2022Program: TOKEN_2022_PROGRAM_ID,
        })
        .remainingAccounts(
          await redeemAccounts(connection, beforeRedeem, investorA.publicKey)
        )
        .signers([investorA])
        .rpc()
    );
    say(
      `  투자자 A 수령: ${show(
        (await balance(usdc, investorA.publicKey)) - usdcBefore,
        usdc
      )}` +
        ` + ${show(
          (await balance(bplr, investorA.publicKey)) - bplrBefore,
          bplr
        )}`
    );
    say(
      `  투자자 A 남은 지분: ${show(
        await balance(staple, investorA.publicKey),
        staple
      )}`
    );
    await printNav(assets);
  }

  await step("권한 확인: 투자자 A가 BPLR 가격을 바꾸려 함");
  say(
    `  거절됨: ${await expectRejected(
      program.methods
        .setPrice(bplr.mint, bn(price("100")))
        .accountsPartial({ admin: investorA.publicKey, vault })
        .signers([investorA])
        .rpc()
    )}`
  );
  await printNav(assets);

  // --------------------------------------------------------------- log

  const payerAfter = await connection.getBalance(payer.publicKey);
  const lines: string[] = [
    "# STAPLE 금고 시연 기록",
    "",
    "`scripts/demo.ts`가 쓴 파일이다. 손으로 고치지 않는다. 다시 돌리면 덮어쓴다.",
    "",
    `- 실행 시각: ${new Date().toISOString()}`,
    `- RPC: ${RPC_URL}`,
    `- 클러스터 genesis hash: ${genesis}`,
    `- validator 버전: ${version["solana-core"]}`,
    `- 프로그램 ID: ${program.programId.toBase58()}`,
    `- 금고: ${vault.toBase58()}`,
    `- STAPLE mint: ${shareMint.toBase58()}`,
    `- mUSDC mint: ${usdc.mint.toBase58()}`,
    `- BPLR mint: ${bplr.mint.toBase58()}`,
    `- 시연 지갑이 쓴 SOL(수수료 + 계정 임대료 + 참여자 지급분): ${formatUnits(
      BigInt(payerBefore - payerAfter),
      9
    )}`,
    "",
  ];
  for (const [index, entry] of steps.entries()) {
    lines.push(`## ${index + 1}. ${entry.title}`, "");
    if (entry.signature) {
      lines.push(`- 트랜잭션: \`${entry.signature}\``);
      lines.push(
        `- 수수료: ${entry.feeLamports} lamports, 연산량: ${entry.computeUnits} CU`
      );
      if (entry.programLogs.length > 0) {
        lines.push(
          `- 프로그램 로그: ${entry.programLogs
            .map((line) => `\`${line}\``)
            .join(", ")}`
        );
      }
    }
    if (entry.notes.length > 0) {
      lines.push("", "```text", ...entry.notes, "```");
    }
    lines.push("");
  }
  fs.writeFileSync(LOG_PATH, lines.join("\n"));
  console.log(`\n기록 파일: ${LOG_PATH}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

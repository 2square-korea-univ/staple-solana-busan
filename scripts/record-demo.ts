// 데모 영상 녹화용 화면. hackathon/demo-video-script.md의 장면 순서대로 돌아간다.
//
// 실행은 `scripts/record-demo.sh`가 한다(도구와 포트를 확인하고, 빌드하고, 임시 지갑을 만든 뒤
// 이 파일을 부른다). 이 파일은 로컬 validator를 띄우고 프로그램을 배포한 다음 예치, NAV,
// 한도 거절, 가격 갱신, 상환, 권한 거절을 차례로 보여 주고 validator를 끈다.
//
// `scripts/demo.ts`와 같은 금액으로 같은 순서를 밟는다. demo.ts는 기록 파일
// (hackathon/demo-log.md)을 쓰고, 이 파일은 화면에 핵심 값만 보여 준다. 기록 파일은 건드리지 않는다.
//
// 환경변수 (record-demo.sh가 넘긴다)
//   STPL_REC_WORK_DIR   임시 폴더. wallet.json, buffer.json이 들어 있고 원장과 로그를 여기에 둔다
//   STPL_REC_PAUSE      장면 사이에 멈추는 초. 기본 4. `script`면 대본의 장면 길이를 따른다
//   STPL_REC_ENTER      1이면 장면마다 Enter를 기다린다
//   STPL_REC_AUTOSTART  1이면 시작 전에 Enter를 기다리지 않는다
//   STPL_REC_CLEAR      0이면 장면이 바뀔 때 화면을 지우지 않는다
//   NO_COLOR            값이 있으면 색을 쓰지 않는다

import * as anchor from "@anchor-lang/core";
import { AnchorError, Program } from "@anchor-lang/core";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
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
import { ChildProcess, execFile, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import type { StapleVault } from "../target/types/staple_vault";
import {
  PRICE_DECIMALS,
  SHARE_DECIMALS,
  VALUE_DECIMALS,
  VaultAccount,
  assetValue,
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

// ---------------------------------------------------------------- 설정

const ROOT = path.join(__dirname, "..");
const WORK_DIR = process.env.STPL_REC_WORK_DIR ?? "";
// record-demo.sh가 비어 있는지 확인하는 포트와 같아야 한다.
// gossip을 기본값(8000)에 두면 같은 컴퓨터의 다른 validator와 겹쳐 시작하지 못한다.
// Anchor.toml의 [test.validator]와 같은 값을 쓴다.
const RPC_PORT = 8899;
const GOSSIP_PORT = 8801;
const DYNAMIC_PORT_RANGE = "8802-8852";
const RPC_URL = `http://127.0.0.1:${RPC_PORT}`;
const PROGRAM_SO = path.join(ROOT, "target", "deploy", "staple_vault.so");
const PROGRAM_KEYPAIR = path.join(
  ROOT,
  "target",
  "deploy",
  "staple_vault-keypair.json"
);

const TTY_OUT = process.stdout.isTTY === true;
const TTY_IN = process.stdin.isTTY === true;
const COLOR =
  !process.env.NO_COLOR && (TTY_OUT || process.env.FORCE_COLOR === "1");
const CLEAR = TTY_OUT && process.env.STPL_REC_CLEAR !== "0";
const ENTER = process.env.STPL_REC_ENTER === "1" && TTY_IN;
const AUTOSTART = process.env.STPL_REC_AUTOSTART === "1" || !TTY_IN;
const PAUSE_SETTING = process.env.STPL_REC_PAUSE ?? "4";
const SCRIPT_PACE = PAUSE_SETTING === "script";
const PAUSE_SECONDS = SCRIPT_PACE ? 0 : Number(PAUSE_SETTING);

const USDC_DECIMALS = 6;
const BPLR_DECIMALS = 9;
const LABEL_WIDTH = 24;

// ---------------------------------------------------------------- 화면

const paint = (code: string) => (text: string) =>
  COLOR ? `\x1b[${code}m${text}\x1b[0m` : text;
const bold = paint("1");
const dim = paint("2");
const green = paint("32");
const red = paint("31");
const cyan = paint("1;36");

/** 터미널에서 차지하는 칸 수. 한글과 한자는 두 칸이다. */
function width(text: string): number {
  let total = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xff60);
    total += wide ? 2 : 1;
  }
  return total;
}

const pad = (text: string, columns: number) =>
  text + " ".repeat(Math.max(1, columns - width(text)));

const print = (text = "") => process.stdout.write(text + "\n");

/** 성공한 일 한 줄. 트랜잭션이 있으면 서명 앞부분을 붙인다. */
function ok(label: string, value = "", signature?: string): void {
  const tx = signature ? dim(`  tx ${signature.slice(0, 12)}...`) : "";
  print(`  ${green("✔")} ${pad(label, LABEL_WIDTH)}${value}${tx}`);
}

/** 프로그램이 거절한 일 한 줄. 시연에서 일부러 보여 주는 거절이다. */
function rejected(errorName: string, message: string): void {
  print(
    `  ${red("✖")} ${red(pad("거절됨", LABEL_WIDTH))}${red(
      bold(errorName)
    )} ${dim(`(${message})`)}`
  );
}

const info = (label: string, value: string) =>
  print(`    ${dim(pad(label, LABEL_WIDTH))}${value}`);

const note = (text: string) => print(`    ${dim(text)}`);

/** 오래 걸리는 일을 하는 동안 한 줄을 띄웠다가 지운다. 터미널이 아니면 아무것도 찍지 않는다. */
async function during<T>(label: string, work: () => Promise<T>): Promise<T> {
  if (TTY_OUT) {
    process.stdout.write(dim(`  ... ${label}`));
  }
  try {
    return await work();
  } finally {
    if (TTY_OUT) {
      process.stdout.write("\r\x1b[2K");
    }
  }
}

const sleep = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

function waitEnter(prompt: string): Promise<void> {
  return new Promise((resolve) => {
    const reader = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    reader.question(prompt, () => {
      reader.close();
      resolve();
    });
  });
}

/** 숫자를 읽기 쉽게: 천 단위 쉼표, 끝의 0은 소수 둘째 자리까지만 남긴다. */
function pretty(value: bigint, decimals: number, minFraction = 2): string {
  const [whole, fraction = ""] = formatUnits(value, decimals).split(".");
  const trimmed = fraction.replace(/0+$/, "").padEnd(minFraction, "0");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

const percent = (basisPoints: bigint) =>
  `${(Number(basisPoints) / 100).toFixed(1)}%`;

// ---------------------------------------------------------------- 장면

type Scene = {
  title: string;
  /** 대본에 적힌 장면 길이(초). STPL_REC_PAUSE=script일 때 이만큼은 화면에 둔다. */
  seconds: number;
  run: () => Promise<void>;
};

async function play(scenes: Scene[]): Promise<void> {
  for (const [index, scene] of scenes.entries()) {
    const startedAt = Date.now();
    if (CLEAR) {
      process.stdout.write("\x1b[2J\x1b[H");
    }
    print();
    print(`  ${dim(`[${index + 1}/${scenes.length}]`)} ${cyan(scene.title)}`);
    // 선과 줄임표는 ASCII로 쓴다. "─"나 "…"는 터미널 설정에 따라 두 칸으로 나와 줄이 넘친다.
    print(`  ${dim("-".repeat(72))}`);
    await scene.run();

    if (ENTER) {
      await waitEnter(dim("\n  ↵ Enter"));
    } else if (SCRIPT_PACE) {
      const remaining = scene.seconds * 1000 - (Date.now() - startedAt);
      await sleep(Math.max(remaining, 2000));
    } else {
      await sleep(PAUSE_SECONDS * 1000);
    }
  }
}

// ---------------------------------------------------------------- validator

let validator: ChildProcess | undefined;

async function startValidator(connection: Connection): Promise<string> {
  const log = fs.openSync(path.join(WORK_DIR, "validator.log"), "a");
  const child = spawn(
    "solana-test-validator",
    [
      "--reset",
      "--quiet",
      "--ledger",
      path.join(WORK_DIR, "ledger"),
      "--rpc-port",
      String(RPC_PORT),
      "--gossip-port",
      String(GOSSIP_PORT),
      "--dynamic-port-range",
      DYNAMIC_PORT_RANGE,
    ],
    { stdio: ["ignore", log, log] }
  );
  validator = child;
  // 래퍼 스크립트가 비정상 종료 때 이 PID를 보고 validator를 끈다.
  fs.writeFileSync(path.join(WORK_DIR, "validator.pid"), String(child.pid));

  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) {
      throw new Error(
        `validator가 시작하지 못했다 (종료 코드 ${child.exitCode})`
      );
    }
    try {
      return (await connection.getVersion())["solana-core"];
    } catch {
      await sleep(500);
    }
  }
  throw new Error("validator가 60초 안에 응답하지 않았다");
}

async function stopValidator(): Promise<boolean> {
  const child = validator;
  validator = undefined;
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return false;
  }
  const exited = new Promise<void>((resolve) =>
    child.once("exit", () => resolve())
  );
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
  await exited;
  clearTimeout(timer);
  return true;
}

/** `solana program deploy`를 돌리고 Program Id와 서명만 돌려준다. 긴 출력은 버린다. */
function deployProgram(): Promise<{ programId: string; signature: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      "solana",
      [
        "program",
        "deploy",
        "--url",
        RPC_URL,
        "--keypair",
        path.join(WORK_DIR, "wallet.json"),
        // 버퍼 키를 넘기지 않으면 CLI가 임시 키의 복구 문구를 화면에 찍는다.
        "--buffer",
        path.join(WORK_DIR, "buffer.json"),
        "--program-id",
        PROGRAM_KEYPAIR,
        PROGRAM_SO,
      ],
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`프로그램 배포 실패: ${stderr.trim() || error}`));
          return;
        }
        resolve({
          programId: /Program Id: (\S+)/.exec(stdout)?.[1] ?? "",
          signature: /Signature: (\S+)/.exec(stdout)?.[1] ?? "",
        });
      }
    );
  });
}

// ---------------------------------------------------------------- 시연

type Asset = {
  symbol: string;
  mint: PublicKey;
  programId: PublicKey;
  decimals: number;
};

async function main(): Promise<void> {
  if (!WORK_DIR || !fs.existsSync(path.join(WORK_DIR, "wallet.json"))) {
    throw new Error(
      "이 파일은 직접 부르지 않는다. bash scripts/record-demo.sh 로 실행한다"
    );
  }
  const payer = Keypair.fromSecretKey(
    Uint8Array.from(
      JSON.parse(fs.readFileSync(path.join(WORK_DIR, "wallet.json"), "utf8"))
    )
  );
  const connection = new Connection(RPC_URL, "confirmed");
  const provider = new anchor.AnchorProvider(
    connection,
    new anchor.Wallet(payer),
    { commitment: "confirmed", preflightCommitment: "confirmed" }
  );
  anchor.setProvider(provider);
  const idl = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, "target", "idl", "staple_vault.json"),
      "utf8"
    )
  ) as StapleVault;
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
  let usdc: Asset;
  let bplr: Asset;

  // ------------------------------------------------------------ helpers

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

  const balance = async (asset: Asset, owner: PublicKey) =>
    (
      await getAccount(
        connection,
        ataOf(asset, owner),
        undefined,
        asset.programId
      )
    ).amount;

  const amountOf = (value: bigint, asset: Asset) =>
    `${pretty(value, asset.decimals)} ${asset.symbol}`;
  const usd = (value: bigint) => `${pretty(value, VALUE_DECIMALS)} USD`;
  const short = (key: PublicKey) => `${key.toBase58().slice(0, 8)}...`;

  const deposit = (user: Keypair, asset: Asset, amount: bigint) =>
    program.methods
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
        price: bn(parseUnits(params.usdPrice, PRICE_DECIMALS)),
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

  const setPrice = (signer: Keypair, asset: Asset, usdPrice: string) =>
    program.methods
      .setPrice(asset.mint, bn(parseUnits(usdPrice, PRICE_DECIMALS)))
      .accountsPartial({ admin: signer.publicKey, vault })
      .signers([signer])
      .rpc();

  /**
   * 거절돼야 하는 호출을 보내고 프로그램의 오류 설명을 돌려준다. 통과하거나 기대와 다른 오류로
   * 거절되면 시연을 멈춘다. 틀린 화면을 녹화하지 않기 위해서다.
   */
  async function expectRejected(
    action: Promise<unknown>,
    expected: string
  ): Promise<string> {
    try {
      await action;
    } catch (error) {
      if (
        error instanceof AnchorError &&
        error.error.errorCode.code === expected
      ) {
        return error.error.errorMessage;
      }
      throw error;
    }
    throw new Error(`${expected}로 거절돼야 하는 트랜잭션이 통과했다`);
  }

  type Snapshot = {
    state: VaultAccount;
    navUsd: bigint;
    sharePriceUsd: bigint;
  };

  async function snapshot(): Promise<Snapshot> {
    const view = await program.methods.nav().accountsPartial({ vault }).view();
    return {
      state: await program.account.vault.fetch(vault),
      navUsd: big(view.navUsd),
      sharePriceUsd: big(view.sharePriceUsd),
    };
  }

  const symbolOf = (mint: PublicKey) =>
    [usdc, bplr].find((asset) => asset.mint.equals(mint))?.symbol ?? "?";

  /** 금고의 핵심 값: NAV, 지분 1개 가격, 슬롯별 수량. */
  function showVault(current: Snapshot): void {
    print();
    info("금고 NAV", bold(usd(current.navUsd)));
    info("STAPLE 1개", bold(usd(current.sharePriceUsd)));
    info(
      "금고 보유 자산",
      current.state.assets
        .map(
          (slot) =>
            `${pretty(big(slot.balance), slot.decimals)} ${symbolOf(slot.mint)}`
        )
        .join(" + ")
    );
  }

  /** 금고 가치에서 `asset`이 차지하는 몫(bps). `extra`만큼 더 넣은 뒤의 값을 볼 때 쓴다. */
  function weightBps(current: Snapshot, asset: Asset, extra = 0n): bigint {
    const slot = current.state.assets.find((entry) =>
      entry.mint.equals(asset.mint)
    );
    if (!slot) {
      throw new Error(`등록되지 않은 자산: ${asset.symbol}`);
    }
    const added = assetValue(extra, big(slot.price), slot.decimals);
    const value =
      assetValue(big(slot.balance), big(slot.price), slot.decimals) + added;
    return (value * 10_000n) / (current.navUsd + added);
  }

  // ------------------------------------------------------------- scenes

  const scenes: Scene[] = [
    {
      title: "STAPLE 금고 — 여러 자산을 한 토큰으로 (Solana MVP)",
      seconds: 15,
      run: async () => {
        print();
        print(
          `    ${bold("여러 자산을 금고 하나에 맡기고 토큰 하나로 보유한다")}`
        );
        print();
        note("스테이블코인과 부산 실물자산(RWA) 토큰을 한 금고에 담는다");
        note("로컬 validator 시연. 자산은 모두 모의 토큰이다");
      },
    },
    {
      title: "로컬 validator 시작, 프로그램 배포",
      seconds: 15,
      run: async () => {
        const version = await during("validator 시작 중", () =>
          startValidator(connection)
        );
        ok(
          "로컬 validator 시작",
          `solana-test-validator ${version} · ${RPC_URL}`
        );

        await during("시연 지갑에 로컬 SOL 지급 중", async () => {
          const signature = await connection.requestAirdrop(
            payer.publicKey,
            100 * LAMPORTS_PER_SOL
          );
          const latest = await connection.getLatestBlockhash();
          await connection.confirmTransaction({ signature, ...latest });
        });

        ok(
          "프로그램 빌드 결과",
          `staple_vault.so ${fs
            .statSync(PROGRAM_SO)
            .size.toLocaleString("en-US")}바이트`
        );
        const deployed = await during("프로그램 배포 중", deployProgram);
        if (deployed.programId !== program.programId.toBase58()) {
          throw new Error(
            `배포된 프로그램 ID(${deployed.programId})가 IDL의 ID와 다르다`
          );
        }
        ok("프로그램 배포", "", deployed.signature);
        info("Program Id", bold(deployed.programId));
        note("devnet에도 같은 명령(solana program deploy)으로 올렸다");
      },
    },
    {
      title: "모의 자산 발행: mUSDC와 부산항 물류 매출채권 토큰 BPLR",
      seconds: 20,
      run: async () => {
        await during("참여자 준비 중", async () => {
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
          await sendAndConfirmTransaction(connection, transaction, [payer]);
        });

        usdc = {
          symbol: "mUSDC",
          mint: await during("mUSDC 발행 중", () =>
            createMint(connection, payer, payer.publicKey, null, USDC_DECIMALS)
          ),
          programId: TOKEN_PROGRAM_ID,
          decimals: USDC_DECIMALS,
        };
        ok(
          "mUSDC 발행",
          `SPL Token · 자릿수 ${USDC_DECIMALS} · mint ${short(usdc.mint)}`
        );

        const bplrMint = Keypair.generate();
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
        const bplrSignature = await during("BPLR 발행 중", async () => {
          const mintSpace = getMintLen([ExtensionType.MetadataPointer]);
          const metadataSpace = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
          const transaction = new Transaction().add(
            SystemProgram.createAccount({
              fromPubkey: payer.publicKey,
              newAccountPubkey: bplrMint.publicKey,
              space: mintSpace,
              lamports: await connection.getMinimumBalanceForRentExemption(
                mintSpace + metadataSpace
              ),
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
          return sendAndConfirmTransaction(connection, transaction, [
            payer,
            bplrMint,
          ]);
        });
        bplr = {
          symbol: "BPLR",
          mint: bplrMint.publicKey,
          programId: TOKEN_2022_PROGRAM_ID,
          decimals: BPLR_DECIMALS,
        };
        ok(
          "BPLR 발행",
          `Token-2022 · 자릿수 ${BPLR_DECIMALS} · mint ${short(bplr.mint)}`,
          bplrSignature
        );
        const onChain = await getTokenMetadata(connection, bplr.mint);
        info("BPLR 온체인 메타데이터", `${onChain?.name} / ${onChain?.symbol}`);
        info(
          "",
          (onChain?.additionalMetadata ?? [])
            .slice(0, 2)
            .map(([field, value]) => `${field}: ${value}`)
            .join(" · ")
        );

        await during("투자자 계정 준비 중", async () => {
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
        });
        ok(
          "투자자 A에게 지급",
          amountOf(await balance(usdc, investorA.publicKey), usdc)
        );
        ok(
          "투자자 B에게 지급",
          amountOf(await balance(bplr, investorB.publicKey), bplr)
        );
        print();
        note("모의 토큰입니다. 실제 채권과 연결돼 있지 않습니다");
      },
    },
    {
      title: "금고 생성과 자산 슬롯 등록",
      seconds: 20,
      run: async () => {
        const created = await during("금고 생성 중", () =>
          program.methods
            .initializeVault(3600)
            .accountsPartial({ admin: operator.publicKey })
            .signers([operator])
            .rpc()
        );
        ok(
          "금고 생성",
          `금고 ${short(vault)} · STAPLE mint ${short(shareMint)}`,
          created
        );
        await during("투자자 지분 계정 준비 중", async () => {
          for (const investor of [investorA, investorB]) {
            await openAta(staple, investor.publicKey);
          }
        });
        ok(
          "자산 등록 mUSDC",
          "",
          await during("자산 등록 중", () =>
            register(usdc, {
              usdPrice: "1",
              cap: "1000000",
              maxWeightBps: 10_000,
              isRwa: false,
            })
          )
        );
        ok(
          "자산 등록 BPLR",
          "RWA 슬롯",
          await during("자산 등록 중", () =>
            register(bplr, {
              usdPrice: "10",
              cap: "50000",
              maxWeightBps: 4_000,
              isRwa: true,
            })
          )
        );

        const { state } = await snapshot();
        print();
        const row = (cells: string[]) =>
          `    ${pad(cells[0], 6)}${pad(cells[1], 14)}${pad(cells[2], 14)}${pad(
            cells[3],
            16
          )}${cells[4]}`;
        print(dim(row(["슬롯", "자산", "가격", "예치 한도", "비중 한도"])));
        for (const [index, slot] of state.assets.entries()) {
          print(
            row([
              String(index),
              symbolOf(slot.mint) + (slot.isRwa ? " (RWA)" : ""),
              `${pretty(big(slot.price), PRICE_DECIMALS)} USD`,
              `${pretty(big(slot.depositCap), slot.decimals, 0)}개`,
              `${slot.maxWeightBps / 100}%`,
            ])
          );
        }
      },
    },
    {
      title: "예치: 투자자 A가 1,000 mUSDC를 넣는다",
      seconds: 15,
      run: async () => {
        const signature = await during("예치 중", () =>
          deposit(investorA, usdc, parseUnits("1000", USDC_DECIMALS))
        );
        ok("예치 1,000 mUSDC", "", signature);
        info(
          "투자자 A 수령",
          green(
            bold(amountOf(await balance(staple, investorA.publicKey), staple))
          )
        );
        note("첫 예치의 0.001 STAPLE은 금고에 잠근다 (지분 가격 조작 방지)");
        showVault(await snapshot());
      },
    },
    {
      title: "예치: 투자자 B가 실물자산 토큰 60 BPLR(600 USD)을 넣는다",
      seconds: 15,
      run: async () => {
        const signature = await during("예치 중", () =>
          deposit(investorB, bplr, parseUnits("60", BPLR_DECIMALS))
        );
        ok("예치 60 BPLR", "", signature);
        info(
          "투자자 B 수령",
          green(
            bold(amountOf(await balance(staple, investorB.publicKey), staple))
          )
        );
        const current = await snapshot();
        showVault(current);
        info("BPLR 비중", `${percent(weightBps(current, bplr))} (한도 40%)`);
      },
    },
    {
      title: "한도 초과 거절: 투자자 B가 BPLR 10개를 더 넣으려 한다",
      seconds: 12,
      run: async () => {
        const before = await snapshot();
        const extra = parseUnits("10", BPLR_DECIMALS);
        rejected(
          "WeightCapExceeded",
          await during("예치 시도 중", () =>
            expectRejected(deposit(investorB, bplr, extra), "WeightCapExceeded")
          )
        );
        note(
          `넣으면 BPLR 비중이 ${percent(
            weightBps(before, bplr, extra)
          )}가 되어 한도 40%를 넘는다`
        );
        const after = await snapshot();
        if (after.navUsd !== before.navUsd) {
          throw new Error("거절된 예치가 금고 NAV를 바꿨다");
        }
        info("금고 NAV", `${usd(after.navUsd)} (그대로)`);
      },
    },
    {
      title: "가격 갱신: 운영사가 BPLR을 10.00 → 10.25 USD로 올린다",
      seconds: 15,
      run: async () => {
        const before = await snapshot();
        const signature = await during("가격 갱신 중", () =>
          setPrice(operator, bplr, "10.25")
        );
        const after = await snapshot();
        ok("BPLR 가격 갱신", "10.00 → 10.25 USD", signature);
        print();
        info("금고 NAV", `${usd(before.navUsd)} → ${bold(usd(after.navUsd))}`);
        info(
          "STAPLE 1개",
          `${usd(before.sharePriceUsd)} → ${bold(usd(after.sharePriceUsd))}`
        );
      },
    },
    {
      title: "상환: 투자자 A가 500 STAPLE을 태우고 바스켓을 받는다",
      seconds: 18,
      run: async () => {
        const before = await snapshot();
        const amount = parseUnits("500", SHARE_DECIMALS);
        const usdcBefore = await balance(usdc, investorA.publicKey);
        const bplrBefore = await balance(bplr, investorA.publicKey);
        const signature = await during("상환 중", async () =>
          program.methods
            .redeem(bn(amount), expectedRedeem(before.state, amount).map(bn))
            .accountsPartial({
              user: investorA.publicKey,
              vault,
              shareMint,
              userShare: ataOf(staple, investorA.publicKey),
              tokenProgram: TOKEN_PROGRAM_ID,
              token2022Program: TOKEN_2022_PROGRAM_ID,
            })
            .remainingAccounts(
              await redeemAccounts(
                connection,
                before.state,
                investorA.publicKey
              )
            )
            .signers([investorA])
            .rpc()
        );
        ok("상환 500 STAPLE", "", signature);
        info(
          "투자자 A 수령",
          green(
            bold(
              `${amountOf(
                (await balance(usdc, investorA.publicKey)) - usdcBefore,
                usdc
              )} + ${amountOf(
                (await balance(bplr, investorA.publicKey)) - bplrBefore,
                bplr
              )}`
            )
          )
        );
        info(
          "투자자 A 남은 지분",
          amountOf(await balance(staple, investorA.publicKey), staple)
        );
        note(
          "상환은 가격을 쓰지 않는다. 금고의 모든 자산을 지분 비율대로 준다"
        );
        showVault(await snapshot());
      },
    },
    {
      title: "권한 거절: 투자자 A가 BPLR 가격을 바꾸려 한다",
      seconds: 10,
      run: async () => {
        rejected(
          "Unauthorized",
          await during("가격 변경 시도 중", () =>
            expectRejected(setPrice(investorA, bplr, "100"), "Unauthorized")
          )
        );
        note("가격과 한도는 금고 관리자만 바꾼다");
        const { state } = await snapshot();
        const slot = state.assets.find((entry) => entry.mint.equals(bplr.mint));
        info(
          "BPLR 가격",
          `${pretty(big(slot?.price ?? 0), PRICE_DECIMALS)} USD (그대로)`
        );
      },
    },
  ];

  // 래퍼가 준비 단계에서 테스트를 돌렸으면 그 결과 줄을 그대로 보여 준다.
  const testsPath = path.join(WORK_DIR, "tests.txt");
  if (fs.existsSync(testsPath)) {
    const [integration, unit] = fs
      .readFileSync(testsPath, "utf8")
      .split("\n")
      .map((line) => line.trim());
    scenes.push({
      title: "테스트: 예치, 상환, NAV, 권한, 반올림 경계",
      seconds: 13,
      run: async () => {
        ok("통합 테스트", `anchor test → ${bold(integration)}`);
        ok("단위 테스트", `cargo test → ${bold(unit)}`);
        print();
        note("이 녹화를 시작하기 직전에 같은 빌드로 돌린 결과다");
      },
    });
  }
  scenes.push({
    title: "다음 단계",
    seconds: 12,
    run: async () => {
      print();
      print(
        "    공개 앱 (devnet)  https://2square-korea-univ.github.io/staple-solana-busan/app/"
      );
      print();
      print("    1. Pyth 가격 연동");
      print("    2. 외부 감사");
      print("    3. 2027년 상반기 메인넷");
      print();
      note("감사합니다");
    },
  });

  // --------------------------------------------------------------- run

  if (!AUTOSTART) {
    await waitEnter(
      "\n  준비가 끝났다. 화면 기록을 시작한 뒤 Enter를 누르면 3초 뒤에 시작한다 "
    );
    for (const count of [3, 2, 1]) {
      process.stdout.write(dim(`  ${count} `));
      await sleep(1000);
    }
    print();
  }
  const startedAt = Date.now();
  await play(scenes);

  if (CLEAR) {
    process.stdout.write("\x1b[2J\x1b[H");
  }
  print();
  if (await stopValidator()) {
    ok("정리", "로컬 validator 종료");
  }
  note(
    `시연 ${scenes.length}장면, ${Math.round(
      (Date.now() - startedAt) / 1000
    )}초`
  );
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void stopValidator().finally(() => process.exit(130));
  });
}

main()
  .then(() => process.exit(0))
  .catch(async (error) => {
    if (TTY_OUT) {
      process.stdout.write("\r\x1b[2K");
    }
    print();
    print(
      `  ${red("✖")} ${red(bold("실패"))} ${
        error instanceof Error ? error.message : String(error)
      }`
    );
    // validator가 죽은 이유(포트 충돌 등)는 원장 폴더의 로그에 남는다. 임시 폴더는 끝나면
    // 지워지므로 원인이 되는 줄만 지금 보여 준다.
    const logPath = path.join(WORK_DIR, "ledger", "validator.log");
    if (WORK_DIR && fs.existsSync(logPath)) {
      const causes = fs
        .readFileSync(logPath, "utf8")
        .split("\n")
        .filter((line) => /panicked|Address already in use/.test(line))
        .slice(-4);
      if (causes.length > 0) {
        print(dim("    validator 로그:"));
        causes.forEach((line) => print(dim(`      ${line.slice(0, 160)}`)));
      }
    }
    await stopValidator();
    process.exit(1);
  });

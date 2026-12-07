// 금고 읽기와 명령 보내기. 화면(React)과 로컬 검증 스크립트(scripts/e2e-localnet.ts)가 함께 쓴다.
// 브라우저 저장소나 React에 기대지 않는다.

import { AnchorProvider, BN, Program } from "@anchor-lang/core";
import {
  ExtensionType,
  LENGTH_SIZE,
  MINT_SIZE,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TYPE_SIZE,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMetadataPointerInstruction,
  createInitializeMint2Instruction,
  createInitializeMintInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
  getMintLen,
  getTokenMetadata,
  unpackAccount,
} from "@solana/spl-token";
import { createInitializeInstruction, createUpdateFieldInstruction, pack } from "@solana/spl-token-metadata";
import {
  AccountMeta,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import idlJson from "../idl/staple_vault.json";
import type { StapleVault } from "../idl/staple_vault";
import { PRICE_DECIMALS, Slot, VaultState, parseUnits, reservePda, vaultPda } from "./staple";

/** Anchor가 서명에 쓰는 지갑 모양. wallet-adapter의 useAnchorWallet()과 같다. */
export type SignerWallet = {
  publicKey: PublicKey;
  signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>;
  signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]>;
};

export type StapleProgram = Program<StapleVault>;

const READ_ONLY_KEY = new PublicKey("11111111111111111111111111111111");

/** 지갑이 없을 때 조회만 하는 지갑. 서명을 요청하면 오류를 낸다. */
export const readOnlyWallet: SignerWallet = {
  publicKey: READ_ONLY_KEY,
  signTransaction: () => Promise.reject(new Error("WalletNotConnected")),
  signAllTransactions: () => Promise.reject(new Error("WalletNotConnected")),
};

/** 키페어 하나로 서명하는 지갑(데모 지갑과 검증 스크립트용). */
export function keypairWallet(keypair: Keypair): SignerWallet {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([keypair]);
    else tx.partialSign(keypair);
    return tx;
  };
  return {
    publicKey: keypair.publicKey,
    signTransaction: async (tx) => sign(tx),
    signAllTransactions: async (txs) => txs.map(sign),
  };
}

export function makeProgram(connection: Connection, wallet: SignerWallet, programId?: PublicKey): StapleProgram {
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const idl = { ...idlJson, address: (programId ?? new PublicKey(idlJson.address)).toBase58() };
  return new Program<StapleVault>(idl as StapleVault, provider);
}

const big = (value: BN | number | bigint) => (typeof value === "bigint" ? value : BigInt(value.toString()));
const bn = (value: bigint | number) => new BN(value.toString());

// ------------------------------------------------------------------ 읽기

export async function programDeployed(connection: Connection, programId: PublicKey): Promise<boolean> {
  const info = await connection.getAccountInfo(programId);
  return Boolean(info?.executable);
}

export async function fetchVault(program: StapleProgram, admin: PublicKey): Promise<VaultState | null> {
  const address = vaultPda(program.programId, admin);
  const raw = await program.account.vault.fetchNullable(address);
  if (!raw) return null;
  return {
    address,
    admin: raw.admin,
    shareMint: raw.shareMint,
    totalShares: big(raw.totalShares),
    maxPriceAgeSecs: raw.maxPriceAgeSecs,
    assets: raw.assets.map(
      (slot): Slot => ({
        mint: slot.mint,
        reserve: slot.reserve,
        price: big(slot.price),
        priceUpdatedAt: Number(slot.priceUpdatedAt.toString()),
        depositCap: big(slot.depositCap),
        balance: big(slot.balance),
        maxWeightBps: slot.maxWeightBps,
        decimals: slot.decimals,
        depositsEnabled: slot.depositsEnabled,
        isRwa: slot.isRwa,
      }),
    ),
  };
}

export type NavView = {
  navUsd: bigint;
  totalShares: bigint;
  sharePriceUsd: bigint;
  stale: boolean;
  timestamp: number;
};

/**
 * 프로그램의 `nav` 명령을 시뮬레이션으로 부른다(상태를 바꾸지 않는다).
 * 수수료 납부자는 관리자 주소로 둔다. 서명 검사를 끄므로 누구의 지갑도 필요 없다.
 */
export async function simulateNav(program: StapleProgram, vault: VaultState): Promise<NavView> {
  const connection = program.provider.connection;
  const instruction = await program.methods.nav().accountsPartial({ vault: vault.address }).instruction();
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({
    payerKey: vault.admin,
    recentBlockhash: blockhash,
    instructions: [instruction],
  }).compileToV0Message();
  const result = await connection.simulateTransaction(new VersionedTransaction(message), {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed",
  });
  if (result.value.err) {
    throw Object.assign(new Error(`nav 시뮬레이션 실패: ${JSON.stringify(result.value.err)}`), {
      logs: result.value.logs ?? undefined,
    });
  }
  const data = result.value.returnData?.data?.[0];
  if (!data) throw new Error("nav 시뮬레이션이 값을 돌려주지 않았다");
  const bytes = Buffer.from(data, "base64");
  let decoded: { navUsd: BN; totalShares: BN; sharePriceUsd: BN; stale: boolean; timestamp: BN };
  try {
    decoded = program.coder.types.decode("navView", bytes);
  } catch {
    decoded = program.coder.types.decode("NavView", bytes);
  }
  return {
    navUsd: big(decoded.navUsd),
    totalShares: big(decoded.totalShares),
    sharePriceUsd: big(decoded.sharePriceUsd),
    stale: decoded.stale,
    timestamp: Number(decoded.timestamp.toString()),
  };
}

export type MintInfo = {
  mint: PublicKey;
  programId: PublicKey;
  mintAuthority: PublicKey | null;
  symbol?: string;
  name?: string;
};

/** 자산 mint의 토큰 프로그램, 발행 권한, Token-2022 온체인 메타데이터(있으면). */
export async function fetchMintInfos(connection: Connection, mints: PublicKey[]): Promise<MintInfo[]> {
  if (mints.length === 0) return [];
  const infos = await connection.getMultipleAccountsInfo(mints, "confirmed");
  return Promise.all(
    mints.map(async (mint, index) => {
      const info = infos[index];
      if (!info) return { mint, programId: TOKEN_PROGRAM_ID, mintAuthority: null };
      const programId = info.owner;
      // mint 레이아웃: mint_authority option(4) + pubkey(32)이 맨 앞이다. 두 토큰 프로그램이 같다.
      const hasAuthority = info.data.readUInt32LE(0) === 1;
      const mintAuthority = hasAuthority ? new PublicKey(info.data.subarray(4, 36)) : null;
      let symbol: string | undefined;
      let name: string | undefined;
      if (programId.equals(TOKEN_2022_PROGRAM_ID)) {
        try {
          const metadata = await getTokenMetadata(connection, mint, "confirmed");
          symbol = metadata?.symbol || undefined;
          name = metadata?.name || undefined;
        } catch {
          // 메타데이터 확장이 없는 Token-2022 mint다.
        }
      }
      return { mint, programId, mintAuthority, symbol, name };
    }),
  );
}

export type Holdings = {
  sol: bigint;
  /** 자산 mint 순서대로 지갑의 연결 토큰 계정(ATA) 잔액. 계정이 없으면 0. */
  assets: bigint[];
  staple: bigint;
};

export async function fetchHoldings(
  connection: Connection,
  owner: PublicKey,
  mints: MintInfo[],
  shareMint: PublicKey | null,
): Promise<Holdings> {
  const targets = mints.map((info) => ({ mint: info.mint, programId: info.programId }));
  if (shareMint) targets.push({ mint: shareMint, programId: TOKEN_PROGRAM_ID });
  const atas = targets.map((t) => getAssociatedTokenAddressSync(t.mint, owner, true, t.programId));
  const [sol, accounts] = await Promise.all([
    connection.getBalance(owner, "confirmed"),
    atas.length ? connection.getMultipleAccountsInfo(atas, "confirmed") : Promise.resolve([]),
  ]);
  const amounts = accounts.map((info, index) =>
    info ? unpackAccount(atas[index], info, targets[index].programId).amount : 0n,
  );
  return {
    sol: BigInt(sol),
    assets: amounts.slice(0, mints.length),
    staple: shareMint ? amounts[mints.length] ?? 0n : 0n,
  };
}

// ------------------------------------------------------------------ 로컬 시연 준비

export async function airdrop(connection: Connection, to: PublicKey, sol: number): Promise<string> {
  const signature = await connection.requestAirdrop(to, sol * LAMPORTS_PER_SOL);
  const latest = await connection.getLatestBlockhash("confirmed");
  await connection.confirmTransaction({ signature, ...latest }, "confirmed");
  return signature;
}

export type MockAsset = {
  symbol: string;
  name: string;
  decimals: number;
  programId: PublicKey;
  usdPrice: string;
  cap: string;
  maxWeightBps: number;
  isRwa: boolean;
  /** "모의 토큰 받기"로 한 번에 주는 수량. */
  grant: string;
};

/** 시연과 같은 두 자산. 수치는 scripts/demo.ts와 같다. */
export const DEMO_ASSETS: MockAsset[] = [
  {
    symbol: "mUSDC",
    name: "Mock USDC",
    decimals: 6,
    programId: TOKEN_PROGRAM_ID,
    usdPrice: "1",
    cap: "1000000",
    maxWeightBps: 10_000,
    isRwa: false,
    grant: "1000",
  },
  {
    symbol: "BPLR",
    name: "Busan Port Logistics Receivable (mock)",
    decimals: 9,
    programId: TOKEN_2022_PROGRAM_ID,
    usdPrice: "10",
    cap: "50000",
    maxWeightBps: 4_000,
    isRwa: true,
    grant: "100",
  },
];

/**
 * 모의 자산 mint를 만든다. 발행 권한과 수수료는 `issuer`(브라우저의 시연용 발행 키)가 진다.
 * Token-2022 자산은 이름과 기호를 온체인 메타데이터에 넣는다.
 */
export async function createMockMint(connection: Connection, issuer: Keypair, asset: MockAsset): Promise<PublicKey> {
  const mint = Keypair.generate();
  const transaction = new Transaction();
  if (asset.programId.equals(TOKEN_2022_PROGRAM_ID)) {
    const metadata = {
      mint: mint.publicKey,
      name: asset.name,
      symbol: asset.symbol,
      uri: "",
      additionalMetadata: [["status", "mock token for demo, no real-world claim"]] as [string, string][],
    };
    const mintSpace = getMintLen([ExtensionType.MetadataPointer]);
    const metadataSpace = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
    const lamports = await connection.getMinimumBalanceForRentExemption(mintSpace + metadataSpace);
    transaction.add(
      SystemProgram.createAccount({
        fromPubkey: issuer.publicKey,
        newAccountPubkey: mint.publicKey,
        space: mintSpace,
        lamports,
        programId: TOKEN_2022_PROGRAM_ID,
      }),
      createInitializeMetadataPointerInstruction(mint.publicKey, issuer.publicKey, mint.publicKey, TOKEN_2022_PROGRAM_ID),
      createInitializeMintInstruction(mint.publicKey, asset.decimals, issuer.publicKey, null, TOKEN_2022_PROGRAM_ID),
      createInitializeInstruction({
        programId: TOKEN_2022_PROGRAM_ID,
        metadata: mint.publicKey,
        updateAuthority: issuer.publicKey,
        mint: mint.publicKey,
        mintAuthority: issuer.publicKey,
        name: metadata.name,
        symbol: metadata.symbol,
        uri: metadata.uri,
      }),
      ...metadata.additionalMetadata.map(([field, value]) =>
        createUpdateFieldInstruction({
          programId: TOKEN_2022_PROGRAM_ID,
          metadata: mint.publicKey,
          updateAuthority: issuer.publicKey,
          field,
          value,
        }),
      ),
    );
  } else {
    const lamports = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);
    transaction.add(
      SystemProgram.createAccount({
        fromPubkey: issuer.publicKey,
        newAccountPubkey: mint.publicKey,
        space: MINT_SIZE,
        lamports,
        programId: TOKEN_PROGRAM_ID,
      }),
      createInitializeMint2Instruction(mint.publicKey, asset.decimals, issuer.publicKey, null, TOKEN_PROGRAM_ID),
    );
  }
  await sendAndConfirmTransaction(connection, transaction, [issuer, mint], { commitment: "confirmed" });
  return mint.publicKey;
}

/** 발행 키로 모의 토큰을 `owner`에게 발행한다. 받는 계정이 없으면 발행 키가 만들어 준다. */
export async function mintMock(
  connection: Connection,
  issuer: Keypair,
  mint: MintInfo,
  owner: PublicKey,
  amount: bigint,
): Promise<string> {
  const ata = getAssociatedTokenAddressSync(mint.mint, owner, true, mint.programId);
  const transaction = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(issuer.publicKey, ata, owner, mint.mint, mint.programId),
    createMintToInstruction(mint.mint, ata, issuer.publicKey, amount, [], mint.programId),
  );
  return sendAndConfirmTransaction(connection, transaction, [issuer], { commitment: "confirmed" });
}

export type RegisterInput = {
  mint: PublicKey;
  programId: PublicKey;
  decimals: number;
  usdPrice: string;
  cap: string;
  maxWeightBps: number;
  isRwa: boolean;
};

function registerBuilder(program: StapleProgram, admin: PublicKey, vault: PublicKey, input: RegisterInput) {
  return program.methods
    .registerAsset({
      price: bn(parseUnits(input.usdPrice, PRICE_DECIMALS)),
      depositCap: bn(parseUnits(input.cap, input.decimals)),
      maxWeightBps: input.maxWeightBps,
      pythFeedId: Array(32).fill(0),
      isRwa: input.isRwa,
    })
    .accountsPartial({
      admin,
      vault,
      assetMint: input.mint,
      reserve: reservePda(program.programId, vault, input.mint),
      tokenProgram: input.programId,
    });
}

/** 금고를 만들고 자산을 등록한다. 서명은 관리자(연결한 지갑) 한 번이다. */
export async function initializeVault(
  program: StapleProgram,
  maxPriceAgeSecs: number,
  assets: RegisterInput[],
): Promise<string> {
  const admin = program.provider.publicKey!;
  const vault = vaultPda(program.programId, admin);
  const registers = await Promise.all(
    assets.map((input) => registerBuilder(program, admin, vault, input).instruction()),
  );
  return program.methods
    .initializeVault(maxPriceAgeSecs)
    .accountsPartial({ admin })
    .postInstructions(registers)
    .rpc();
}

// ------------------------------------------------------------------ 사용자 명령

export async function deposit(
  program: StapleProgram,
  vault: VaultState,
  asset: MintInfo,
  amount: bigint,
  minSharesOut: bigint,
): Promise<string> {
  const user = program.provider.publicKey!;
  const userShare = getAssociatedTokenAddressSync(vault.shareMint, user, true, TOKEN_PROGRAM_ID);
  return program.methods
    .deposit(bn(amount), bn(minSharesOut))
    .accountsPartial({
      user,
      vault: vault.address,
      assetMint: asset.mint,
      reserve: reservePda(program.programId, vault.address, asset.mint),
      userAsset: getAssociatedTokenAddressSync(asset.mint, user, true, asset.programId),
      shareMint: vault.shareMint,
      userShare,
      assetTokenProgram: asset.programId,
      shareTokenProgram: TOKEN_PROGRAM_ID,
    })
    .preInstructions([
      createAssociatedTokenAccountIdempotentInstruction(user, userShare, user, vault.shareMint, TOKEN_PROGRAM_ID),
    ])
    .rpc();
}

/**
 * 상환. remaining accounts는 슬롯 순서대로 [mint, 보관 계정, 받는 계정].
 * 받는 계정(지갑의 ATA)이 없는 자산은 같은 트랜잭션 앞에서 만든다.
 */
export async function redeem(
  program: StapleProgram,
  vault: VaultState,
  mints: MintInfo[],
  shares: bigint,
  minAmountsOut: bigint[],
): Promise<string> {
  const connection = program.provider.connection;
  const user = program.provider.publicKey!;
  const recipients = vault.assets.map((slot, index) =>
    getAssociatedTokenAddressSync(slot.mint, user, true, mints[index].programId),
  );
  const existing = await connection.getMultipleAccountsInfo(recipients, "confirmed");
  const create: TransactionInstruction[] = [];
  existing.forEach((info, index) => {
    if (!info) {
      const slot = vault.assets[index];
      create.push(
        createAssociatedTokenAccountIdempotentInstruction(user, recipients[index], user, slot.mint, mints[index].programId),
      );
    }
  });
  const remaining: AccountMeta[] = vault.assets.flatMap((slot, index) => [
    { pubkey: slot.mint, isSigner: false, isWritable: false },
    { pubkey: slot.reserve, isSigner: false, isWritable: true },
    { pubkey: recipients[index], isSigner: false, isWritable: true },
  ]);
  return program.methods
    .redeem(bn(shares), minAmountsOut.map(bn))
    .accountsPartial({
      user,
      vault: vault.address,
      shareMint: vault.shareMint,
      userShare: getAssociatedTokenAddressSync(vault.shareMint, user, true, TOKEN_PROGRAM_ID),
      tokenProgram: TOKEN_PROGRAM_ID,
      token2022Program: TOKEN_2022_PROGRAM_ID,
    })
    .preInstructions(create)
    .remainingAccounts(remaining)
    .rpc();
}

// ------------------------------------------------------------------ 관리자 명령

export async function setPrice(program: StapleProgram, vault: VaultState, mint: PublicKey, usdPrice: string) {
  return program.methods
    .setPrice(mint, bn(parseUnits(usdPrice, PRICE_DECIMALS)))
    .accountsPartial({ admin: program.provider.publicKey!, vault: vault.address })
    .rpc();
}

export async function setAssetConfig(
  program: StapleProgram,
  vault: VaultState,
  mint: PublicKey,
  depositCap: bigint,
  maxWeightBps: number,
  depositsEnabled: boolean,
) {
  return program.methods
    .setAssetConfig(mint, bn(depositCap), maxWeightBps, depositsEnabled)
    .accountsPartial({ admin: program.provider.publicKey!, vault: vault.address })
    .rpc();
}

export async function registerAsset(program: StapleProgram, vault: VaultState, input: RegisterInput) {
  return registerBuilder(program, program.provider.publicKey!, vault.address, input).rpc();
}

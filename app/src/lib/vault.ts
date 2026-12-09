// 금고 읽기와 명령 보내기. 화면(React)과 로컬 검증 스크립트(scripts/e2e-localnet.ts)가 함께 쓴다.
// 브라우저 저장소나 React에 기대지 않는다.

import { AnchorProvider, BN, Program } from "@anchor-lang/core";
import {
  AuthorityType,
  ExtensionType,
  LENGTH_SIZE,
  MINT_SIZE,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TYPE_SIZE,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMetadataPointerInstruction,
  createInitializeMint2Instruction,
  createInitializeMintInstruction,
  createMintToInstruction,
  createSetAuthorityInstruction,
  createSyncNativeInstruction,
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
import {
  PRICE_DECIMALS,
  type Position,
  type Slot,
  type VaultState,
  type Venue,
  faucetClaimPda,
  faucetPda,
  nameOf,
  parseUnits,
  reservePda,
  vaultPda,
} from "./staple";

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

export const big = (value: BN | number | bigint) => (typeof value === "bigint" ? value : BigInt(value.toString()));
export const bn = (value: bigint | number) => new BN(value.toString());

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
    // name 필드가 생기기 전에 만든 금고(devnet 시연 금고)는 이 자리가 0바이트로 읽힌다. 그 금고가 STAPLE이다.
    name: nameOf(raw.name) || "STAPLE",
    numeraire: "sol" in raw.numeraire ? "sol" : "usd",
    allocator: raw.allocator,
    bufferBps: raw.bufferBps,
    maxRateAprBps: raw.maxRateAprBps,
    venues: raw.venues.map(
      (venue): Venue => ({
        kind: "mockShares" in venue.kind ? "shares" : "ctoken",
        program: venue.program,
        maxWeightBps: venue.maxWeightBps,
        depositsEnabled: venue.depositsEnabled,
        label: nameOf(venue.label),
      }),
    ),
    positions: raw.positions.map(
      (position): Position => ({
        assetIndex: position.assetIndex,
        venueIndex: position.venueIndex,
        venueState: position.venueState,
        receipt: position.receipt,
        staging: position.staging,
        units: big(position.units),
        rate: big(position.rate),
        rateUpdatedAt: Number(position.rateUpdatedAt.toString()),
        available: big(position.available),
        impaired: position.impaired,
        peakRate: big(position.peakRate),
      }),
    ),
  };
}

/** 예치·상환이 포지션 순서대로 넘기는 랜딩처 상태 계정(읽기 전용). 포지션이 없으면 빈 목록. */
export function venueStateMetas(vault: VaultState): AccountMeta[] {
  return vault.positions.map((position) => ({ pubkey: position.venueState, isSigner: false, isWritable: false }));
}

/** `nav` 명령의 결과. 이름은 USD지만 값의 단위는 금고 단위 자산(staple-sol은 SOL)이다. */
export type NavView = {
  navUsd: bigint;
  totalShares: bigint;
  sharePriceUsd: bigint;
  stale: boolean;
  timestamp: number;
  /** NAV 가운데 랜딩처에 나가 있는 가치. */
  deployedUsd: bigint;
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
  let decoded: { navUsd: BN; totalShares: BN; sharePriceUsd: BN; stale: boolean; timestamp: BN; deployedUsd: BN };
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
    deployedUsd: big(decoded.deployedUsd),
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

export type FaucetState = {
  /** faucet PDA. 열려 있으면 이 주소가 모의 토큰 mint의 발행 권한을 가진다. */
  address: PublicKey;
  open: boolean;
  /** 한 번 받는 수량(자산 최소 단위). 열리지 않았으면 0. */
  amountPerClaim: bigint;
  /** 지갑이 이미 받았는지. 지갑이 없으면 null. */
  claimed: boolean | null;
};

/** 자산 mint 순서대로 faucet 상태와(지갑이 있으면) 받았는지. */
export async function fetchFaucets(
  program: StapleProgram,
  vault: PublicKey,
  mints: PublicKey[],
  owner: PublicKey | null,
): Promise<FaucetState[]> {
  if (mints.length === 0) return [];
  const connection = program.provider.connection;
  const faucets = mints.map((mint) => faucetPda(program.programId, vault, mint));
  const claims = owner ? faucets.map((faucet) => faucetClaimPda(program.programId, faucet, owner)) : [];
  const [states, claimInfos] = await Promise.all([
    program.account.faucet.fetchMultiple(faucets, "confirmed"),
    claims.length ? connection.getMultipleAccountsInfo(claims, "confirmed") : Promise.resolve([]),
  ]);
  return faucets.map((address, index) => {
    const state = states[index];
    return {
      address,
      open: Boolean(state),
      amountPerClaim: state ? big(state.amountPerClaim) : 0n,
      claimed: owner ? Boolean(claimInfos[index]) : null,
    };
  });
}

// ------------------------------------------------------------------ 시연 준비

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
  /** faucet이 지갑 하나에 한 번 주는 수량. */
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

export type MockMintOptions = {
  /** 발행 권한을 넘길 faucet의 프로그램과 금고. 금고가 아직 없어도 주소는 정해져 있다. */
  faucet: { programId: PublicKey; vault: PublicKey };
  /** 권한을 넘기기 전에 먼저 발행해 둘 수량(금고 시드 예치용). */
  seed?: { owner: PublicKey; amount: bigint };
};

/**
 * 모의 자산 mint를 만들고 발행 권한을 faucet PDA로 넘긴다. 트랜잭션 하나다.
 * 만드는 동안만 `payer`가 발행 권한을 쥔다(Token-2022 메타데이터 초기화에 발행 권한 서명이
 * 필요하다). 넘긴 뒤에는 프로그램의 `claim_faucet`으로만 발행된다.
 * Token-2022 자산은 이름과 기호를 온체인 메타데이터에 넣는다.
 */
export async function createMockMint(
  connection: Connection,
  payer: Keypair,
  asset: MockAsset,
  options: MockMintOptions,
): Promise<PublicKey> {
  const mint = Keypair.generate();
  const programId = asset.programId;
  const transaction = new Transaction();
  if (programId.equals(TOKEN_2022_PROGRAM_ID)) {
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
        fromPubkey: payer.publicKey,
        newAccountPubkey: mint.publicKey,
        space: mintSpace,
        lamports,
        programId,
      }),
      createInitializeMetadataPointerInstruction(mint.publicKey, payer.publicKey, mint.publicKey, programId),
      createInitializeMintInstruction(mint.publicKey, asset.decimals, payer.publicKey, null, programId),
      createInitializeInstruction({
        programId,
        metadata: mint.publicKey,
        updateAuthority: payer.publicKey,
        mint: mint.publicKey,
        mintAuthority: payer.publicKey,
        name: metadata.name,
        symbol: metadata.symbol,
        uri: metadata.uri,
      }),
      ...metadata.additionalMetadata.map(([field, value]) =>
        createUpdateFieldInstruction({
          programId,
          metadata: mint.publicKey,
          updateAuthority: payer.publicKey,
          field,
          value,
        }),
      ),
    );
  } else {
    const lamports = await connection.getMinimumBalanceForRentExemption(MINT_SIZE);
    transaction.add(
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: mint.publicKey,
        space: MINT_SIZE,
        lamports,
        programId,
      }),
      createInitializeMint2Instruction(mint.publicKey, asset.decimals, payer.publicKey, null, programId),
    );
  }
  if (options.seed) {
    const ata = getAssociatedTokenAddressSync(mint.publicKey, options.seed.owner, true, programId);
    transaction.add(
      createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata, options.seed.owner, mint.publicKey, programId),
      createMintToInstruction(mint.publicKey, ata, payer.publicKey, options.seed.amount, [], programId),
    );
  }
  const faucet = faucetPda(options.faucet.programId, options.faucet.vault, mint.publicKey);
  transaction.add(
    createSetAuthorityInstruction(mint.publicKey, payer.publicKey, AuthorityType.MintTokens, faucet, [], programId),
  );
  await sendAndConfirmTransaction(connection, transaction, [payer, mint], { commitment: "confirmed" });
  return mint.publicKey;
}

export type RegisterInput = {
  mint: PublicKey;
  programId: PublicKey;
  decimals: number;
  usdPrice: string;
  cap: string;
  maxWeightBps: number;
  isRwa: boolean;
  /** 있으면 등록과 같은 트랜잭션에서 faucet을 연다(지갑 하나가 한 번 받는 수량, 소수점 적용 전). */
  faucetGrant?: string;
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

function openFaucetBuilder(program: StapleProgram, admin: PublicKey, vault: PublicKey, input: RegisterInput) {
  return program.methods
    .openFaucet(bn(parseUnits(input.faucetGrant ?? "0", input.decimals)))
    .accountsPartial({
      admin,
      vault,
      assetMint: input.mint,
      faucet: faucetPda(program.programId, vault, input.mint),
      tokenProgram: input.programId,
    });
}

/** 등록 명령과(faucetGrant가 있으면) faucet 열기 명령. */
async function registerInstructions(program: StapleProgram, admin: PublicKey, vault: PublicKey, input: RegisterInput) {
  const list = [await registerBuilder(program, admin, vault, input).instruction()];
  if (input.faucetGrant) list.push(await openFaucetBuilder(program, admin, vault, input).instruction());
  return list;
}

/** 금고를 만들고 자산을 등록하고 faucet을 연다. 서명은 관리자(연결한 지갑) 한 번이다. */
export async function initializeVault(
  program: StapleProgram,
  maxPriceAgeSecs: number,
  assets: RegisterInput[],
): Promise<string> {
  const admin = program.provider.publicKey!;
  const vault = vaultPda(program.programId, admin);
  const rest = (await Promise.all(assets.map((input) => registerInstructions(program, admin, vault, input)))).flat();
  return program.methods
    .initializeVault(maxPriceAgeSecs)
    .accountsPartial({ admin })
    .postInstructions(rest)
    .rpc();
}

// ------------------------------------------------------------------ 사용자 명령

/**
 * 예치. 포지션이 있는 금고(바스켓)는 포지션 순서대로 랜딩처 상태 계정을 붙인다. 예치 명령이 그
 * 자리에서 교환비를 읽어 NAV를 잰다.
 * wSOL은 지갑의 SOL을 같은 트랜잭션 앞에서 감싼다(wSOL 계정에 이미 있는 양을 빼고 모자란 만큼).
 */
export async function deposit(
  program: StapleProgram,
  vault: VaultState,
  asset: MintInfo,
  amount: bigint,
  minSharesOut: bigint,
): Promise<string> {
  const user = program.provider.publicKey!;
  const userShare = getAssociatedTokenAddressSync(vault.shareMint, user, true, TOKEN_PROGRAM_ID);
  const userAsset = getAssociatedTokenAddressSync(asset.mint, user, true, asset.programId);
  const wrap: TransactionInstruction[] = [];
  if (asset.mint.equals(NATIVE_MINT)) {
    const info = await program.provider.connection.getAccountInfo(userAsset, "confirmed");
    const held = info ? unpackAccount(userAsset, info, TOKEN_PROGRAM_ID).amount : 0n;
    wrap.push(createAssociatedTokenAccountIdempotentInstruction(user, userAsset, user, NATIVE_MINT, TOKEN_PROGRAM_ID));
    if (amount > held) {
      wrap.push(
        SystemProgram.transfer({ fromPubkey: user, toPubkey: userAsset, lamports: amount - held }),
        createSyncNativeInstruction(userAsset, TOKEN_PROGRAM_ID),
      );
    }
  }
  return program.methods
    .deposit(bn(amount), bn(minSharesOut))
    .accountsPartial({
      user,
      vault: vault.address,
      assetMint: asset.mint,
      reserve: reservePda(program.programId, vault.address, asset.mint),
      userAsset,
      shareMint: vault.shareMint,
      userShare,
      assetTokenProgram: asset.programId,
      shareTokenProgram: TOKEN_PROGRAM_ID,
    })
    .preInstructions([
      ...wrap,
      createAssociatedTokenAccountIdempotentInstruction(user, userShare, user, vault.shareMint, TOKEN_PROGRAM_ID),
    ])
    .remainingAccounts(venueStateMetas(vault))
    .rpc();
}

/**
 * 버퍼만 쓰는 상환(포지션이 없는 금고). remaining accounts는 슬롯 순서대로 [mint, 보관 계정, 받는 계정].
 * 받는 계정(지갑의 ATA)이 없는 자산은 같은 트랜잭션 앞에서 만든다.
 * 포지션이 있는 금고는 계정이 많아 baskets.ts의 `redeemBasket`(v0 트랜잭션)으로 보낸다.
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

/** 자산을 등록한다. faucetGrant가 있으면 같은 트랜잭션에서 faucet도 연다. */
export async function registerAsset(program: StapleProgram, vault: VaultState, input: RegisterInput) {
  const admin = program.provider.publicKey!;
  const transaction = new Transaction().add(...(await registerInstructions(program, admin, vault.address, input)));
  return program.provider.sendAndConfirm!(transaction);
}

// ------------------------------------------------------------------ faucet

/**
 * 열려 있고 아직 받지 않은 faucet에서 모의 토큰을 받는다. 자산이 여럿이어도 서명은 한 번이다.
 * 받는 토큰 계정(ATA)이 없으면 같은 트랜잭션 앞에서 만든다.
 */
export async function claimFaucets(
  program: StapleProgram,
  mints: MintInfo[],
  faucets: FaucetState[],
): Promise<string> {
  const user = program.provider.publicKey!;
  const transaction = new Transaction();
  for (const [index, info] of mints.entries()) {
    const faucet = faucets[index];
    if (!faucet?.open || faucet.claimed) continue;
    const ata = getAssociatedTokenAddressSync(info.mint, user, true, info.programId);
    transaction.add(
      createAssociatedTokenAccountIdempotentInstruction(user, ata, user, info.mint, info.programId),
      await program.methods
        .claimFaucet()
        .accountsPartial({
          user,
          faucet: faucet.address,
          mint: info.mint,
          claim: faucetClaimPda(program.programId, faucet.address, user),
          userToken: ata,
          tokenProgram: info.programId,
        })
        .instruction(),
    );
  }
  if (transaction.instructions.length === 0) throw new Error("받을 수 있는 faucet이 없다");
  return program.provider.sendAndConfirm!(transaction);
}

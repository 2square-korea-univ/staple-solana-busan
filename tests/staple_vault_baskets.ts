// STAPLE 바스켓 통합 테스트. 로컬 validator에서 돈다(`anchor test`).
//
// staple-usd: 달러 스테이블 4종(USDC·USDT SPL, PYUSD Token-2022, 이자형 USDY)을 담고
//   랜딩처 세 곳(Kamino형·Save형 cToken 준비금, marginfi형 몫 은행)에 나눠 예치한다.
//   처별 상한, 버퍼, 버퍼 부족 시 랜딩처 출금, 사용률 100% 때의 NAV·상환, 손상 표시,
//   교환비 조작(직접 송금, 급등)과 계정 바꿔치기를 다룬다.
// staple-sol: wSOL과 LST 3종을 SOL 단위로 담는 별도 금고.
//
// 랜딩처는 모두 로컬 모의 프로그램(mock_ctoken_lending, mock_share_lending)이다.

import * as anchor from "@anchor-lang/core";
import { AnchorError, Program } from "@anchor-lang/core";
import {
  AccountMeta,
  AddressLookupTableAccount,
  AddressLookupTableProgram,
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotent,
  createMint,
  createSyncNativeInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  mintTo,
  transferChecked,
} from "@solana/spl-token";
import { assert } from "chai";
import { StapleVault } from "../target/types/staple_vault";
import { MockCtokenLending } from "../target/types/mock_ctoken_lending";
import { MockShareLending } from "../target/types/mock_share_lending";
import {
  DEAD_SHARES,
  RATE_SCALE,
  VaultAccount,
  assetValue,
  big,
  bn,
  expectedRedeem,
  expectedShares,
  holdingOf,
  nameOf,
  navOf,
  receiptPda,
  redeemAccounts,
  reservePda,
  shareMintPda,
  stagingPda,
  unitsValue,
  vaultPda,
  venueAuthorityPda,
  venueStateAccounts,
} from "../client/staple";

type Asset = { mint: PublicKey; programId: PublicKey; decimals: number };

/** 포지션 하나와 그 랜딩처 계정. */
type Pos = {
  index: number;
  venueIndex: number;
  kind: "ctoken" | "shares";
  asset: Asset;
  operator: Keypair;
  venueProgram: PublicKey;
  venueState: PublicKey;
  venueLiquidity: PublicKey;
  /** cToken형은 영수증 mint, 몫형은 자리만 채우려고 상태 계정을 다시 넣는다. */
  receiptMint: PublicKey;
  receipt: PublicKey;
  staging: PublicKey;
  authority: PublicKey;
};

const USD = 100_000_000n; // 1.00 USD, 10^8 단위
const ONE_SOL = 100_000_000n; // SOL 단위 금고에서 1.00 SOL
const NO_PYTH_FEED = Array(32).fill(0);
const FULL_WEIGHT = 10_000;
/** 테스트에서 교환비 상승을 사실상 막지 않는 속도 상한(연 bps, u32 안). */
const OPEN_APR = 4_000_000_000;
const SECONDS_PER_YEAR = 31_536_000n;

describe("staple_vault baskets", () => {
  anchor.setProvider(anchor.AnchorProvider.env());
  const provider = anchor.getProvider() as anchor.AnchorProvider;
  const connection = provider.connection;
  const program = anchor.workspace.stapleVault as Program<StapleVault>;
  const ctoken = anchor.workspace
    .mockCtokenLending as Program<MockCtokenLending>;
  const shares = anchor.workspace.mockShareLending as Program<MockShareLending>;
  const payer = (provider.wallet as anchor.Wallet).payer;

  // ---------------------------------------------------------------- helpers

  async function fund(...keypairs: Keypair[]): Promise<void> {
    const transaction = new Transaction();
    for (const keypair of keypairs) {
      transaction.add(
        SystemProgram.transfer({
          fromPubkey: payer.publicKey,
          toPubkey: keypair.publicKey,
          lamports: 20_000_000_000,
        })
      );
    }
    await sendAndConfirmTransaction(connection, transaction, [payer]);
  }

  async function newAsset(
    decimals: number,
    programId = TOKEN_PROGRAM_ID
  ): Promise<Asset> {
    const mint = await createMint(
      connection,
      payer,
      payer.publicKey,
      null,
      decimals,
      undefined,
      undefined,
      programId
    );
    return { mint, programId, decimals };
  }

  function ataOf(asset: Asset, owner: PublicKey): PublicKey {
    return getAssociatedTokenAddressSync(
      asset.mint,
      owner,
      true,
      asset.programId
    );
  }

  async function openAta(asset: Asset, owner: PublicKey): Promise<PublicKey> {
    return createAssociatedTokenAccountIdempotent(
      connection,
      payer,
      asset.mint,
      owner,
      undefined,
      asset.programId
    );
  }

  async function give(
    asset: Asset,
    owner: PublicKey,
    amount: bigint
  ): Promise<void> {
    const account = await openAta(asset, owner);
    await mintTo(
      connection,
      payer,
      asset.mint,
      account,
      payer,
      amount,
      [],
      undefined,
      asset.programId
    );
  }

  async function balanceOf(
    account: PublicKey,
    programId = TOKEN_PROGRAM_ID
  ): Promise<bigint> {
    return (await getAccount(connection, account, undefined, programId)).amount;
  }

  async function expectError(
    action: Promise<unknown>,
    code: string
  ): Promise<void> {
    let failure: any;
    try {
      await action;
    } catch (error) {
      failure = error;
    }
    assert.isDefined(
      failure,
      `expected ${code}, but the transaction succeeded`
    );
    if (failure instanceof AnchorError) {
      assert.equal(failure.error.errorCode.code, code);
      return;
    }
    const text = [
      String(failure?.message ?? failure),
      ...(failure?.logs ?? []),
      ...(failure?.transactionLogs ?? []),
    ].join("\n");
    assert.include(text, code);
  }

  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  const fetchVault = (vault: PublicKey) => program.account.vault.fetch(vault);

  /** 프로그램의 `math::guard_rate`와 같은 계산. */
  function guardRate(
    oldRate: bigint,
    newRate: bigint,
    elapsed: bigint,
    maxApr: bigint
  ): bigint {
    if (newRate <= oldRate) {
      return newRate;
    }
    const capped =
      elapsed < 0n
        ? 0n
        : elapsed > SECONDS_PER_YEAR
        ? SECONDS_PER_YEAR
        : elapsed;
    const allowed =
      oldRate + (oldRate * maxApr * capped) / (10_000n * SECONDS_PER_YEAR);
    return newRate < allowed ? newRate : allowed;
  }

  /** 끝수 처리 없는 자산 X 보유량 × 10^12(포지션은 정확한 유리수 대신 저장된 교환비로). */
  function exactHolding(state: VaultAccount, index: number): bigint {
    let total = big(state.assets[index].balance) * RATE_SCALE;
    for (const position of state.positions) {
      if (position.assetIndex === index && !position.impaired) {
        total += big(position.units) * big(position.rate);
      }
    }
    return total;
  }

  /** 상환·예치 뒤 자산마다 지분 1개당 보유량이 줄지 않았는지(가격·교환비가 같을 때). */
  function assertPerShareNotLower(
    before: VaultAccount,
    after: VaultAccount
  ): void {
    const sharesBefore = big(before.totalShares);
    const sharesAfter = big(after.totalShares);
    for (let index = 0; index < before.assets.length; index += 1) {
      assert.isTrue(
        exactHolding(after, index) * sharesBefore >=
          exactHolding(before, index) * sharesAfter,
        `holding per share fell for asset ${index}`
      );
    }
  }

  /** 지분 1개당 NAV가 줄지 않았는지(가격이 같을 때). */
  function assertNavPerShareNotLower(
    before: VaultAccount,
    after: VaultAccount
  ): void {
    const exact = (state: VaultAccount) =>
      state.assets.reduce(
        (sum, slot, index) =>
          sum +
          exactHolding(state, index) *
            big(slot.price) *
            10n ** BigInt(18 - slot.decimals),
        0n
      );
    assert.isTrue(
      exact(after) * big(before.totalShares) >=
        exact(before) * big(after.totalShares),
      "NAV per share went down"
    );
  }

  /** 보관 계정 잔액 >= 장부 수량, 영수증 잔액 >= 포지션 몫. */
  async function assertBooksCovered(
    vault: PublicKey,
    pos: Pos[]
  ): Promise<void> {
    const state = await fetchVault(vault);
    const mintInfos = await connection.getMultipleAccountsInfo(
      state.assets.map((slot) => slot.mint)
    );
    for (const [index, slot] of state.assets.entries()) {
      const actual = await balanceOf(slot.reserve, mintInfos[index]!.owner);
      assert.isTrue(actual >= big(slot.balance), `reserve ${index} is short`);
    }
    for (const [index, position] of state.positions.entries()) {
      const p = pos[index];
      const held =
        p.kind === "ctoken"
          ? await balanceOf(position.receipt)
          : big(
              (await shares.account.lendingAccount.fetch(position.receipt))
                .shares
            );
      assert.isTrue(
        held >= big(position.units),
        `position ${index} receipt is short`
      );
    }
  }

  /** 처별 비중 <= 상한, 자산별 버퍼 >= buffer_bps (allocate 직후 불변식). */
  function assertCapsAndBuffers(state: VaultAccount): void {
    const navFloor = navOf(state);
    for (const [venueIndex, venue] of state.venues.entries()) {
      let value = 0n;
      for (const position of state.positions) {
        if (position.venueIndex !== venueIndex || position.impaired) continue;
        const slot = state.assets[position.assetIndex];
        value += assetValue(
          unitsValue(big(position.units), big(position.rate), true),
          big(slot.price),
          slot.decimals,
          true
        );
      }
      assert.isTrue(
        value * 10_000n <= navFloor * BigInt(venue.maxWeightBps),
        `venue ${venueIndex} over its cap`
      );
    }
    const buffer = BigInt(state.bufferBps);
    for (const [index, slot] of state.assets.entries()) {
      assert.isTrue(
        big(slot.balance) * 10_000n >= holdingOf(state, index, true) * buffer,
        `asset ${index} buffer below target`
      );
    }
  }

  // ------------------------------------------------------ mock venues

  async function openReserve(
    operator: Keypair,
    asset: Asset,
    seed: bigint,
    borrow: bigint,
    interest: bigint
  ) {
    await ctoken.methods
      .initReserve()
      .accountsPartial({
        operator: operator.publicKey,
        liquidityMint: asset.mint,
        liquidityTokenProgram: asset.programId,
        collateralTokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([operator])
      .rpc();
    const reserve = PublicKey.findProgramAddressSync(
      [
        Buffer.from("reserve"),
        operator.publicKey.toBuffer(),
        asset.mint.toBuffer(),
      ],
      ctoken.programId
    )[0];
    const state = await ctoken.account.reserve.fetch(reserve);
    const collateral: Asset = {
      mint: state.collateralMint,
      programId: TOKEN_PROGRAM_ID,
      decimals: asset.decimals,
    };
    await give(asset, operator.publicKey, seed * 2n);
    await openAta(collateral, operator.publicKey);
    await ctokenMove(
      operator.publicKey,
      operator,
      asset,
      reserve,
      "deposit",
      seed
    );
    if (borrow > 0n) await reserveBorrow(operator, asset, reserve, borrow);
    if (interest > 0n) await reserveInterest(operator, reserve, interest);
    return { reserve, supply: state.liquiditySupply, collateral };
  }

  async function ctokenMove(
    owner: PublicKey,
    signer: Keypair,
    asset: Asset,
    reserve: PublicKey,
    method: "deposit" | "withdraw",
    amount: bigint
  ) {
    const state = await ctoken.account.reserve.fetch(reserve);
    const collateral: Asset = {
      mint: state.collateralMint,
      programId: TOKEN_PROGRAM_ID,
      decimals: asset.decimals,
    };
    return ctoken.methods[method](bn(amount))
      .accountsPartial({
        owner,
        reserve,
        liquidityMint: asset.mint,
        liquiditySupply: state.liquiditySupply,
        collateralMint: state.collateralMint,
        userLiquidity: ataOf(asset, owner),
        userCollateral: ataOf(collateral, owner),
        liquidityTokenProgram: asset.programId,
        collateralTokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([signer])
      .rpc();
  }

  async function reserveBorrow(
    operator: Keypair,
    asset: Asset,
    reserve: PublicKey,
    amount: bigint,
    method: "borrow" | "repay" = "borrow"
  ) {
    const state = await ctoken.account.reserve.fetch(reserve);
    await ctoken.methods[method](bn(amount))
      .accountsPartial({
        operator: operator.publicKey,
        reserve,
        liquidityMint: asset.mint,
        liquiditySupply: state.liquiditySupply,
        operatorLiquidity: ataOf(asset, operator.publicKey),
        liquidityTokenProgram: asset.programId,
      })
      .signers([operator])
      .rpc();
  }

  async function reserveInterest(
    operator: Keypair,
    reserve: PublicKey,
    amount: bigint,
    method: "accrueInterest" | "writeOff" = "accrueInterest"
  ) {
    await ctoken.methods[method](bn(amount))
      .accountsPartial({ operator: operator.publicKey, reserve })
      .signers([operator])
      .rpc();
  }

  async function openBank(
    operator: Keypair,
    asset: Asset,
    seed: bigint,
    borrow: bigint,
    interest: bigint
  ) {
    await shares.methods
      .initBank()
      .accountsPartial({
        operator: operator.publicKey,
        mint: asset.mint,
        tokenProgram: asset.programId,
      })
      .signers([operator])
      .rpc();
    const bank = PublicKey.findProgramAddressSync(
      [
        Buffer.from("bank"),
        operator.publicKey.toBuffer(),
        asset.mint.toBuffer(),
      ],
      shares.programId
    )[0];
    const state = await shares.account.bank.fetch(bank);
    await give(asset, operator.publicKey, seed * 2n);
    await shares.methods
      .initAccount()
      .accountsPartial({
        payer: operator.publicKey,
        owner: operator.publicKey,
        bank,
      })
      .signers([operator])
      .rpc();
    const account = PublicKey.findProgramAddressSync(
      [Buffer.from("account"), bank.toBuffer(), operator.publicKey.toBuffer()],
      shares.programId
    )[0];
    await shares.methods
      .deposit(bn(seed))
      .accountsPartial({
        owner: operator.publicKey,
        bank,
        lendingAccount: account,
        mint: asset.mint,
        liquidityVault: state.liquidityVault,
        userToken: ataOf(asset, operator.publicKey),
        tokenProgram: asset.programId,
      })
      .signers([operator])
      .rpc();
    if (borrow > 0n) await bankBorrow(operator, asset, bank, borrow);
    if (interest > 0n) {
      await shares.methods
        .accrueInterest(bn(interest))
        .accountsPartial({ operator: operator.publicKey, bank })
        .signers([operator])
        .rpc();
    }
    return { bank, liquidity: state.liquidityVault };
  }

  async function bankBorrow(
    operator: Keypair,
    asset: Asset,
    bank: PublicKey,
    amount: bigint,
    method: "borrow" | "repay" = "borrow"
  ) {
    const state = await shares.account.bank.fetch(bank);
    await shares.methods[method](bn(amount))
      .accountsPartial({
        operator: operator.publicKey,
        bank,
        mint: asset.mint,
        liquidityVault: state.liquidityVault,
        operatorToken: ataOf(asset, operator.publicKey),
        tokenProgram: asset.programId,
      })
      .signers([operator])
      .rpc();
  }

  // --------------------------------------------------- vault helpers

  function registerAsset(
    admin: Keypair,
    vault: PublicKey,
    asset: Asset,
    price: bigint,
    maxWeightBps = FULL_WEIGHT
  ) {
    return program.methods
      .registerAsset({
        price: bn(price),
        depositCap: bn(10n ** 18n),
        maxWeightBps,
        pythFeedId: NO_PYTH_FEED,
        isRwa: false,
      })
      .accountsPartial({
        admin: admin.publicKey,
        vault,
        assetMint: asset.mint,
        reserve: reservePda(program.programId, vault, asset.mint),
        tokenProgram: asset.programId,
      })
      .signers([admin])
      .rpc();
  }

  async function deposit(
    user: Keypair,
    vault: PublicKey,
    asset: Asset,
    amount: bigint,
    options: { skipVenues?: boolean; minSharesOut?: bigint } = {}
  ) {
    return (await depositMethod(user, vault, asset, amount, options)).rpc();
  }

  /** 예치 명령. 포지션이 있으면 포지션 순서대로 랜딩처 상태 계정을 붙인다. */
  async function depositMethod(
    user: Keypair,
    vault: PublicKey,
    asset: Asset,
    amount: bigint,
    options: { skipVenues?: boolean; minSharesOut?: bigint } = {}
  ) {
    const state = await fetchVault(vault);
    const share: Asset = {
      mint: shareMintPda(program.programId, vault),
      programId: TOKEN_PROGRAM_ID,
      decimals: 6,
    };
    await openAta(share, user.publicKey);
    return program.methods
      .deposit(bn(amount), bn(options.minSharesOut ?? 0n))
      .accountsPartial({
        user: user.publicKey,
        vault,
        assetMint: asset.mint,
        reserve: reservePda(program.programId, vault, asset.mint),
        userAsset: ataOf(asset, user.publicKey),
        shareMint: share.mint,
        userShare: ataOf(share, user.publicKey),
        assetTokenProgram: asset.programId,
        shareTokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts(options.skipVenues ? [] : venueStateAccounts(state))
      .signers([user]);
  }

  function shareOf(vault: PublicKey): Asset {
    return {
      mint: shareMintPda(program.programId, vault),
      programId: TOKEN_PROGRAM_ID,
      decimals: 6,
    };
  }

  function venueOp(
    signer: Keypair,
    vault: PublicKey,
    p: Pos,
    method: "allocate" | "deallocate",
    amount: bigint,
    overrides: Partial<Record<string, PublicKey>> = {}
  ) {
    return program.methods[method](p.index, bn(amount))
      .accountsPartial({
        allocator: signer.publicKey,
        vault,
        assetMint: p.asset.mint,
        reserve: reservePda(program.programId, vault, p.asset.mint),
        venueProgram: p.venueProgram,
        venueState: p.venueState,
        venueLiquidity: p.venueLiquidity,
        receiptMint: p.receiptMint,
        receipt: p.receipt,
        staging: p.staging,
        venueAuthority: p.authority,
        assetTokenProgram: p.asset.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        ...overrides,
      })
      .signers([signer]);
  }

  function syncPosition(vault: PublicKey, p: Pos, state = p.venueState) {
    return program.methods
      .syncPosition(p.index)
      .accountsPartial({ vault, venueState: state })
      .rpc();
  }

  function legMetas(p: Pos, userReceipt: PublicKey): AccountMeta[] {
    const w = (pubkey: PublicKey) => ({
      pubkey,
      isSigner: false,
      isWritable: true,
    });
    return [
      { pubkey: p.venueProgram, isSigner: false, isWritable: false },
      w(p.venueState),
      w(p.venueLiquidity),
      w(p.receiptMint),
      w(p.receipt),
      w(p.staging),
      { pubkey: p.authority, isSigner: false, isWritable: false },
      w(userReceipt),
    ];
  }

  /** 주소 조회 테이블. 바스켓 상환은 계정이 많아 v0 트랜잭션으로 보낸다. */
  let lookupTables = new Map<string, AddressLookupTableAccount>();

  async function lookupTableFor(
    key: string,
    addresses: PublicKey[]
  ): Promise<AddressLookupTableAccount> {
    const existing = lookupTables.get(key);
    if (existing) return existing;
    const slot = await connection.getSlot("finalized");
    const [create, table] = AddressLookupTableProgram.createLookupTable({
      authority: payer.publicKey,
      payer: payer.publicKey,
      recentSlot: slot,
    });
    await sendAndConfirmTransaction(connection, new Transaction().add(create), [
      payer,
    ]);
    // 주소 30개가 넘으면 한 트랜잭션(1232바이트)에 다 넣을 수 없어 나눠 늘린다.
    for (let start = 0; start < addresses.length; start += 20) {
      const extend = AddressLookupTableProgram.extendLookupTable({
        payer: payer.publicKey,
        authority: payer.publicKey,
        lookupTable: table,
        addresses: addresses.slice(start, start + 20),
      });
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(extend),
        [payer]
      );
    }
    const extendedAt = await connection.getSlot();
    while ((await connection.getSlot()) <= extendedAt) {
      await sleep(200);
    }
    const account = (await connection.getAddressLookupTable(table)).value!;
    lookupTables.set(key, account);
    return account;
  }

  async function sendV0(
    instructions: TransactionInstruction[],
    signers: Keypair[],
    table: AddressLookupTableAccount
  ) {
    const { blockhash } = await connection.getLatestBlockhash();
    const message = new TransactionMessage({
      payerKey: signers[0].publicKey,
      recentBlockhash: blockhash,
      instructions: [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
        ...instructions,
      ],
    }).compileToV0Message([table]);
    const transaction = new VersionedTransaction(message);
    transaction.sign(signers);
    const signature = await connection.sendTransaction(transaction, {
      skipPreflight: false,
    });
    const result = await connection.confirmTransaction(signature, "confirmed");
    if (result.value.err) {
      throw new Error(
        `v0 transaction failed: ${JSON.stringify(result.value.err)}`
      );
    }
    return signature;
  }

  async function redeemIx(
    user: Keypair,
    vault: PublicKey,
    amount: bigint,
    legs: AccountMeta[],
    withVenues: boolean,
    minAmountsOut: bigint[] = []
  ) {
    const state = await fetchVault(vault);
    const share = shareOf(vault);
    const remaining = (
      await redeemAccounts(connection, state, user.publicKey)
    ).concat(legs);
    const builder = withVenues
      ? program.methods.redeemWithVenues(bn(amount), minAmountsOut.map(bn))
      : program.methods.redeem(bn(amount), minAmountsOut.map(bn));
    return builder
      .accountsPartial({
        user: user.publicKey,
        vault,
        shareMint: share.mint,
        userShare: ataOf(share, user.publicKey),
        tokenProgram: TOKEN_PROGRAM_ID,
        token2022Program: TOKEN_2022_PROGRAM_ID,
      })
      .remainingAccounts(remaining)
      .instruction();
  }

  // ================================================================ staple-usd

  describe("staple-usd: diversified dollar basket", () => {
    const admin = Keypair.generate();
    const allocator = Keypair.generate();
    const opKamino = Keypair.generate();
    const opSave = Keypair.generate();
    const opMrgn = Keypair.generate();
    const alice = Keypair.generate();
    const bob = Keypair.generate();
    const carol = Keypair.generate();
    const dave = Keypair.generate();
    const mallory = Keypair.generate();
    const vault = vaultPda(program.programId, admin.publicKey);
    const share = shareOf(vault);

    let usdc: Asset, usdt: Asset, pyusd: Asset, usdy: Asset;
    const pos: Pos[] = [];
    let table: AddressLookupTableAccount;

    async function usdTable() {
      const state = await fetchVault(vault);
      const addresses = [
        program.programId,
        ctoken.programId,
        shares.programId,
        TOKEN_PROGRAM_ID,
        TOKEN_2022_PROGRAM_ID,
        vault,
        share.mint,
        ...state.assets.flatMap((slot) => [slot.mint, slot.reserve]),
        ...pos.flatMap((p) => [
          p.venueState,
          p.venueLiquidity,
          p.receiptMint,
          p.receipt,
          p.staging,
          p.authority,
        ]),
      ];
      const unique = [
        ...new Map(addresses.map((a) => [a.toBase58(), a])).values(),
      ];
      return lookupTableFor("usd", unique);
    }

    /** 모든 포지션을 동기화한다. 1초 넘게 기다려, 직전 작업에서 같은 초라 반영되지 않은
     *  랜딩처 반올림 이익까지 반영한다(그래야 다음 명령의 제자리 동기화가 값을 바꾸지 않는다). */
    async function syncAll() {
      await sleep(1_100);
      for (const p of pos) {
        const state = await fetchVault(vault);
        if (!state.positions[p.index].impaired) await syncPosition(vault, p);
      }
    }

    const setApr = (apr: number) =>
      program.methods
        .setBasketConfig(allocator.publicKey, 2_000, apr)
        .accountsPartial({ admin: admin.publicKey, vault })
        .signers([admin])
        .rpc();

    /** 랜딩처 장부의 지금 총 유동성과 영수증 총량. */
    async function venueBook(
      p: Pos
    ): Promise<{ total: bigint; supply: bigint }> {
      if (p.kind === "ctoken") {
        const r = await ctoken.account.reserve.fetch(p.venueState);
        return {
          total: big(r.available) + big(r.borrowed),
          supply: big(r.collateralSupply),
        };
      }
      const b = await shares.account.bank.fetch(p.venueState);
      return {
        total: big(b.available) + big(b.borrowed),
        supply: big(b.totalShares),
      };
    }

    /** 포지션마다 예치 가격에 쓰는 교환비. 프로그램의 `sync_all`이 돌려주는 값과 같다. */
    async function liveRates(): Promise<bigint[]> {
      const state = await fetchVault(vault);
      const rates: bigint[] = [];
      for (const p of pos) {
        const stored = big(state.positions[p.index].rate);
        const { total, supply } = await venueBook(p);
        const live = supply === 0n ? RATE_SCALE : (total * RATE_SCALE) / supply;
        rates.push(state.positions[p.index].impaired ? stored : live);
      }
      return rates;
    }

    /** 포지션마다 상환 몫에 쓰는 교환비 min(저장값, 랜딩처 지금 교환비). */
    async function payRates(): Promise<bigint[]> {
      const state = await fetchVault(vault);
      return (await liveRates()).map((live, i) => {
        const stored = big(state.positions[i].rate);
        return live < stored ? live : stored;
      });
    }

    const recognizeLoss = (signer: Keypair, p: Pos, minRate: bigint) =>
      program.methods
        .recognizeVenueLoss(p.index, bn(minRate))
        .accountsPartial({
          admin: signer.publicKey,
          vault,
          venueState: p.venueState,
        })
        .signers([signer])
        .rpc();

    before(async () => {
      await fund(
        admin,
        allocator,
        opKamino,
        opSave,
        opMrgn,
        alice,
        bob,
        carol,
        dave,
        mallory
      );
      usdc = await newAsset(6);
      usdt = await newAsset(6);
      pyusd = await newAsset(6, TOKEN_2022_PROGRAM_ID);
      usdy = await newAsset(6);
      await give(usdc, alice.publicKey, 5_000_000_000n);
      await give(usdt, bob.publicKey, 5_000_000_000n);
      await give(pyusd, carol.publicKey, 5_000_000_000n);
      await give(usdy, dave.publicKey, 5_000_000_000n);
      await give(usdc, mallory.publicKey, 1_000_000_000n);
      for (const user of [alice, bob, carol, dave, mallory]) {
        for (const asset of [usdc, usdt, pyusd, usdy])
          await openAta(asset, user.publicKey);
      }

      // Kamino형 시장: USDC(교환비 1.02), PYUSD(1.0). Save형: USDT(1.01). marginfi형: USDC(1.03).
      const kUsdc = await openReserve(
        opKamino,
        usdc,
        1_000_000_000n,
        500_000_000n,
        20_000_000n
      );
      const kPyusd = await openReserve(opKamino, pyusd, 1_000_000_000n, 0n, 0n);
      const sUsdt = await openReserve(
        opSave,
        usdt,
        1_000_000_000n,
        400_000_000n,
        10_000_000n
      );
      const mUsdc = await openBank(
        opMrgn,
        usdc,
        1_000_000_000n,
        300_000_000n,
        30_000_000n
      );

      const ctokenPos = (
        index: number,
        venueIndex: number,
        asset: Asset,
        operator: Keypair,
        r: { reserve: PublicKey; supply: PublicKey; collateral: Asset }
      ): Pos => ({
        index,
        venueIndex,
        kind: "ctoken",
        asset,
        operator,
        venueProgram: ctoken.programId,
        venueState: r.reserve,
        venueLiquidity: r.supply,
        receiptMint: r.collateral.mint,
        receipt: receiptPda(program.programId, vault, r.reserve),
        staging: stagingPda(program.programId, vault, r.reserve),
        authority: venueAuthorityPda(program.programId, vault, venueIndex),
      });
      pos.push(ctokenPos(0, 0, usdc, opKamino, kUsdc));
      pos.push(ctokenPos(1, 0, pyusd, opKamino, kPyusd));
      pos.push(ctokenPos(2, 1, usdt, opSave, sUsdt));
      const lending = PublicKey.findProgramAddressSync(
        [
          Buffer.from("account"),
          mUsdc.bank.toBuffer(),
          venueAuthorityPda(program.programId, vault, 2).toBuffer(),
        ],
        shares.programId
      )[0];
      pos.push({
        index: 3,
        venueIndex: 2,
        kind: "shares",
        asset: usdc,
        operator: opMrgn,
        venueProgram: shares.programId,
        venueState: mUsdc.bank,
        venueLiquidity: mUsdc.liquidity,
        receiptMint: mUsdc.bank,
        receipt: lending,
        staging: stagingPda(program.programId, vault, mUsdc.bank),
        authority: venueAuthorityPda(program.programId, vault, 2),
      });
      // in-kind로 받을 cToken 계정
      for (const user of [alice, bob, carol, dave]) {
        for (const p of pos.filter((p) => p.kind === "ctoken")) {
          await openAta(
            { mint: p.receiptMint, programId: TOKEN_PROGRAM_ID, decimals: 6 },
            user.publicKey
          );
        }
      }
    });

    it("creates staple-usd with its own name, share mint, buffer and allocator", async () => {
      await expectError(
        program.methods
          .initializeBasket({
            maxPriceAgeSecs: 3600,
            name: "staple-usd-too-long-name",
            numeraire: { usd: {} },
            allocator: allocator.publicKey,
            bufferBps: 2_000,
            maxRateAprBps: OPEN_APR,
          })
          .accountsPartial({ admin: admin.publicKey })
          .signers([admin])
          .rpc(),
        "InvalidName"
      );
      await expectError(
        program.methods
          .initializeBasket({
            maxPriceAgeSecs: 3600,
            name: "staple-usd",
            numeraire: { usd: {} },
            allocator: allocator.publicKey,
            bufferBps: 10_001,
            maxRateAprBps: OPEN_APR,
          })
          .accountsPartial({ admin: admin.publicKey })
          .signers([admin])
          .rpc(),
        "InvalidBuffer"
      );
      await program.methods
        .initializeBasket({
          maxPriceAgeSecs: 3600,
          name: "staple-usd",
          numeraire: { usd: {} },
          allocator: allocator.publicKey,
          bufferBps: 2_000,
          maxRateAprBps: OPEN_APR,
        })
        .accountsPartial({ admin: admin.publicKey })
        .signers([admin])
        .rpc();
      const state = await fetchVault(vault);
      assert.equal(nameOf(state.name), "staple-usd");
      assert.deepEqual(state.numeraire, { usd: {} });
      assert.isTrue(state.allocator.equals(allocator.publicKey));
      assert.equal(state.bufferBps, 2_000);
      assert.isTrue(state.shareMint.equals(share.mint));

      await registerAsset(admin, vault, usdc, USD);
      await registerAsset(admin, vault, usdt, USD);
      await registerAsset(admin, vault, pyusd, USD);
      await registerAsset(admin, vault, usdy, 105_000_000n, 4_000); // 1.05 USD, 이자형
    });

    it("rejects venue and position setup from anyone but the admin", async () => {
      await expectError(
        program.methods
          .registerVenue({ mockCToken: {} }, 4_000, "kamino-like")
          .accountsPartial({ admin: mallory.publicKey, vault })
          .signers([mallory])
          .rpc(),
        "Unauthorized"
      );
      await expectError(
        program.methods
          .setBasketConfig(mallory.publicKey, 0, OPEN_APR)
          .accountsPartial({ admin: mallory.publicKey, vault })
          .signers([mallory])
          .rpc(),
        "Unauthorized"
      );
    });

    it("registers three venues and four positions, and rejects mismatched ones", async () => {
      await expectError(
        program.methods
          .registerVenue({ mockCToken: {} }, 0, "zero-cap")
          .accountsPartial({ admin: admin.publicKey, vault })
          .signers([admin])
          .rpc(),
        "InvalidWeightCap"
      );
      for (const [kind, cap, label] of [
        [{ mockCToken: {} }, 4_000, "kamino-like"],
        [{ mockCToken: {} }, 3_000, "save-like"],
        [{ mockShares: {} }, 2_500, "marginfi-like"],
      ] as const) {
        await program.methods
          .registerVenue(kind as any, cap, label)
          .accountsPartial({ admin: admin.publicKey, vault })
          .signers([admin])
          .rpc();
      }

      const addCtoken = (
        p: Pos,
        mint = p.asset.mint,
        assetProgram = p.asset.programId
      ) =>
        program.methods
          .addCtokenPosition(p.venueIndex)
          .accountsPartial({
            admin: admin.publicKey,
            vault,
            assetMint: mint,
            venueState: p.venueState,
            receiptMint: p.receiptMint,
            venueAuthority: p.authority,
            receipt: p.receipt,
            staging: stagingPda(program.programId, vault, p.venueState),
            assetTokenProgram: assetProgram,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([admin])
          .rpc();

      // USDT를 USDC 준비금에 묶으려 하면 거절
      await expectError(addCtoken(pos[0], usdt.mint), "VenueAssetMismatch");
      // cToken형 랜딩처에 몫형 포지션을 열려 하면 거절
      await expectError(
        program.methods
          .addSharePosition(0)
          .accountsPartial({
            admin: admin.publicKey,
            vault,
            assetMint: usdc.mint,
            venueState: pos[3].venueState,
            lendingAccount: PublicKey.findProgramAddressSync(
              [
                Buffer.from("account"),
                pos[3].venueState.toBuffer(),
                venueAuthorityPda(program.programId, vault, 0).toBuffer(),
              ],
              shares.programId
            )[0],
            venueAuthority: venueAuthorityPda(program.programId, vault, 0),
            staging: pos[3].staging,
            venueProgram: shares.programId,
            assetTokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([admin])
          .rpc(),
        "VenueKindMismatch"
      );

      await addCtoken(pos[0]);
      await addCtoken(pos[1]);
      await addCtoken(pos[2]);
      await program.methods
        .addSharePosition(2)
        .accountsPartial({
          admin: admin.publicKey,
          vault,
          assetMint: usdc.mint,
          venueState: pos[3].venueState,
          lendingAccount: pos[3].receipt,
          venueAuthority: pos[3].authority,
          staging: pos[3].staging,
          venueProgram: shares.programId,
          assetTokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([admin])
        .rpc();

      const state = await fetchVault(vault);
      assert.lengthOf(state.venues, 3);
      assert.lengthOf(state.positions, 4);
      assert.deepEqual(state.venues[2].kind, { mockShares: {} });
      assert.isTrue(state.venues[0].program.equals(ctoken.programId));
      // 처음 교환비는 랜딩처 장부 그대로: 1.02, 1.0, 1.01, 1.03
      assert.deepEqual(
        state.positions.map((p) => big(p.rate)),
        [1_020_000_000_000n, RATE_SCALE, 1_010_000_000_000n, 1_030_000_000_000n]
      );
      table = await usdTable();
    });

    it("takes four dollar stables, including Token-2022 PYUSD and yield-bearing USDY", async () => {
      await deposit(alice, vault, usdc, 1_000_000_000n);
      await deposit(bob, vault, usdt, 500_000_000n);
      await deposit(carol, vault, pyusd, 300_000_000n);
      const before = await fetchVault(vault);
      // USDY 200개 × 1.05 = 210 USD
      const expected = expectedShares(
        before,
        assetValue(200_000_000n, 105_000_000n, 6)
      );
      await deposit(dave, vault, usdy, 200_000_000n);
      const after = await fetchVault(vault);
      assert.equal(await balanceOf(ataOf(share, dave.publicKey)), expected);
      assert.equal(navOf(after), 2_010_000_000n);
      assertNavPerShareNotLower(before, after);
    });

    it("lets only the allocator move funds to a venue", async () => {
      await expectError(
        venueOp(admin, vault, pos[0], "allocate", 1_000_000n).rpc(),
        "NotAllocator"
      );
      await expectError(
        venueOp(mallory, vault, pos[0], "allocate", 1_000_000n).rpc(),
        "NotAllocator"
      );
    });

    it("spreads deposits over three venues inside their caps and keeps a buffer", async () => {
      const steps: [number, bigint][] = [
        [0, 500_000_000n], // USDC → Kamino형
        [3, 300_000_000n], // USDC → marginfi형
        [2, 350_000_000n], // USDT → Save형
        [1, 200_000_000n], // PYUSD(Token-2022) → Kamino형
      ];
      for (const [index, amount] of steps) {
        const p = pos[index];
        const before = await fetchVault(vault);
        const venueBefore =
          p.kind === "ctoken"
            ? await ctoken.account.reserve.fetch(p.venueState)
            : null;
        await venueOp(allocator, vault, p, "allocate", amount).rpc();
        const after = await fetchVault(vault);

        const minted =
          big(after.positions[index].units) -
          big(before.positions[index].units);
        if (venueBefore) {
          // 랜딩처 공식: 영수증 = 넣은 양 × 영수증 총량 ÷ 총 유동성, 내림
          const total = big(venueBefore.available) + big(venueBefore.borrowed);
          assert.equal(
            minted,
            (amount * big(venueBefore.collateralSupply)) / total
          );
          assert.equal(
            await balanceOf(p.receipt),
            big(after.positions[index].units)
          );
        }
        assert.equal(
          big(
            after.assets[p.asset === usdc ? 0 : p.asset === usdt ? 1 : 2]
              .balance
          ),
          big(
            before.assets[p.asset === usdc ? 0 : p.asset === usdt ? 1 : 2]
              .balance
          ) - amount
        );
        // 배분은 랜딩처 반올림(몇 단위)만큼만 NAV를 줄인다
        assert.isTrue(
          navOf(before) - navOf(after) <= 3n,
          "allocation lost more than rounding"
        );
        assert.equal(big(after.totalShares), big(before.totalShares));
        assertCapsAndBuffers(after);
        assert.equal(await balanceOf(p.staging, p.asset.programId), 0n);
      }
      await assertBooksCovered(vault, pos);
    });

    it("refuses an allocation that would push a venue over its cap", async () => {
      // Kamino형: USDC 500 + PYUSD 200 = 700 / 2010 ≈ 34.8%. USDC 150 더하면 42% > 40%
      await expectError(
        venueOp(allocator, vault, pos[0], "allocate", 150_000_000n).rpc(),
        "VenueCapExceeded"
      );
    });

    it("refuses an allocation that would leave the buffer below 20%", async () => {
      // USDT 버퍼 150 / 500. 100 더 보내면 50 / 500 = 10%
      await expectError(
        venueOp(allocator, vault, pos[2], "allocate", 100_000_000n).rpc(),
        "BufferBelowTarget"
      );
      // 버퍼보다 많이 보내려 해도 거절
      await expectError(
        venueOp(allocator, vault, pos[2], "allocate", 1_000_000_000n).rpc(),
        "BufferBelowTarget"
      );
    });

    it("stops new allocations to a disabled venue but still lets funds come back", async () => {
      const setVenue = (enabled: boolean) =>
        program.methods
          .setVenueConfig(1, 3_000, enabled)
          .accountsPartial({ admin: admin.publicKey, vault })
          .signers([admin])
          .rpc();
      await setVenue(false);
      await expectError(
        venueOp(allocator, vault, pos[2], "allocate", 1_000_000n).rpc(),
        "VenueDisabled"
      );
      const before = await fetchVault(vault);
      const units = 50_000_000n;
      const reserve = await ctoken.account.reserve.fetch(pos[2].venueState);
      const total = big(reserve.available) + big(reserve.borrowed);
      await venueOp(allocator, vault, pos[2], "deallocate", units).rpc();
      const after = await fetchVault(vault);
      const paid = (units * total) / big(reserve.collateralSupply);
      assert.equal(
        big(after.assets[1].balance),
        big(before.assets[1].balance) + paid
      );
      assert.equal(
        big(after.positions[2].units),
        big(before.positions[2].units) - units
      );
      assert.isTrue(navOf(before) - navOf(after) <= 1n);
      await expectError(
        venueOp(
          allocator,
          vault,
          pos[2],
          "deallocate",
          big(after.positions[2].units) + 1n
        ).rpc(),
        "UnitsExceedPosition"
      );
      await setVenue(true);
      await assertBooksCovered(vault, pos);
    });

    it("rejects venue accounts that do not belong to the position", async () => {
      // P0 작업에 Save형 준비금의 영수증 계정을 넘긴다
      await expectError(
        venueOp(allocator, vault, pos[0], "allocate", 1_000_000n, {
          receipt: pos[2].receipt,
        }).rpc(),
        "VenueAccountMismatch"
      );
      // 권한 PDA를 다른 랜딩처의 것으로
      await expectError(
        venueOp(allocator, vault, pos[0], "allocate", 1_000_000n, {
          venueAuthority: pos[2].authority,
        }).rpc(),
        "VenueAccountMismatch"
      );
      // 랜딩처 프로그램을 몫형 프로그램으로
      await expectError(
        venueOp(allocator, vault, pos[0], "allocate", 1_000_000n, {
          venueProgram: shares.programId,
        }).rpc(),
        "VenueAccountMismatch"
      );
      // 동기화에 다른 준비금 상태 계정
      await expectError(
        syncPosition(vault, pos[0], pos[2].venueState),
        "VenueAccountMismatch"
      );
    });

    it("counts venue positions in NAV at their exchange rates", async () => {
      const state = await fetchVault(vault);
      const view = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      assert.equal(big(view.navUsd), navOf(state));
      let deployed = 0n;
      for (const position of state.positions) {
        const slot = state.assets[position.assetIndex];
        deployed += assetValue(
          unitsValue(big(position.units), big(position.rate)),
          big(slot.price),
          slot.decimals
        );
      }
      assert.equal(big(view.deployedUsd), deployed);
      assert.isTrue(
        deployed > 1_000_000_000n,
        "most of the basket should be deployed"
      );
      assert.isFalse(view.stale);
    });

    it("raises NAV and the share price when a venue accrues interest", async () => {
      const before = await fetchVault(vault);
      const viewBefore = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      await reserveInterest(opKamino, pos[0].venueState, 5_000_000n); // 대출 이자 5 USDC
      await sleep(1_500);
      await syncPosition(vault, pos[0]);
      const after = await fetchVault(vault);
      const reserve = await ctoken.account.reserve.fetch(pos[0].venueState);
      const venueRate =
        ((big(reserve.available) + big(reserve.borrowed)) * RATE_SCALE) /
        big(reserve.collateralSupply);
      assert.equal(
        big(after.positions[0].rate),
        guardRate(
          big(before.positions[0].rate),
          venueRate,
          big(after.positions[0].rateUpdatedAt) -
            big(before.positions[0].rateUpdatedAt),
          BigInt(OPEN_APR)
        )
      );
      assert.equal(big(after.positions[0].rate), venueRate);
      const viewAfter = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      assert.isTrue(big(viewAfter.navUsd) > big(viewBefore.navUsd));
      assert.isTrue(
        big(viewAfter.sharePriceUsd) > big(viewBefore.sharePriceUsd)
      );
      assert.equal(big(after.totalShares), big(before.totalShares));
    });

    it("prices a later deposit at the NAV that includes venue interest", async () => {
      await syncAll();
      const before = await fetchVault(vault);
      const value = assetValue(100_000_000n, USD, 6);
      const expected = expectedShares(before, value, await liveRates());
      // 포지션이 없는 계산(버퍼만)으로 나눴다면 더 많은 지분이 나온다
      const naive =
        (value * big(before.totalShares)) /
        before.assets.reduce(
          (s, slot) =>
            s +
            assetValue(big(slot.balance), big(slot.price), slot.decimals, true),
          0n
        );
      assert.isTrue(naive > expected);
      const sharesBefore = await balanceOf(ataOf(share, alice.publicKey));
      await deposit(alice, vault, usdc, 100_000_000n);
      const after = await fetchVault(vault);
      assert.equal(
        await balanceOf(ataOf(share, alice.publicKey)),
        sharesBefore + expected
      );
      assertNavPerShareNotLower(before, after);
    });

    it("ignores tokens donated straight to a venue's liquidity account", async () => {
      const before = await fetchVault(vault);
      await transferChecked(
        connection,
        payer,
        ataOf(usdc, mallory.publicKey),
        usdc.mint,
        pos[0].venueLiquidity,
        mallory,
        100_000_000n,
        6
      );
      await syncPosition(vault, pos[0]);
      const after = await fetchVault(vault);
      assert.equal(big(after.positions[0].rate), big(before.positions[0].rate));
      assert.equal(navOf(after), navOf(before));
    });

    it("recognizes an exchange-rate jump only as fast as the rate limit allows", async () => {
      // 연 10% 상한으로 낮추고 Save형 USDT 준비금 교환비를 1% 올린다
      await syncPosition(vault, pos[2]);
      await setApr(1_000);
      const before = await fetchVault(vault);
      await reserveInterest(opSave, pos[2].venueState, 10_000_000n);
      await sleep(1_500);
      await syncPosition(vault, pos[2]);
      const clamped = await fetchVault(vault);
      const reserve = await ctoken.account.reserve.fetch(pos[2].venueState);
      const venueRate =
        ((big(reserve.available) + big(reserve.borrowed)) * RATE_SCALE) /
        big(reserve.collateralSupply);
      const elapsed =
        big(clamped.positions[2].rateUpdatedAt) -
        big(before.positions[2].rateUpdatedAt);
      assert.equal(
        big(clamped.positions[2].rate),
        guardRate(big(before.positions[2].rate), venueRate, elapsed, 1_000n)
      );
      assert.isTrue(
        big(clamped.positions[2].rate) < venueRate,
        "jump must be held back"
      );
      assert.equal(big(clamped.positions[2].peakRate), venueRate);

      // 눌린 교환비로 지분을 싸게 사지 못한다: 예치 가격은 랜딩처 지금 교환비로 잰다
      const rates = await liveRates();
      assert.equal(rates[2], venueRate);
      const value = assetValue(50_000_000n, USD, 6);
      const atLive = expectedShares(clamped, value, rates);
      assert.isTrue(
        atLive < expectedShares(clamped, value),
        "the held-back rate would sell shares too cheaply"
      );
      const bobShares = await balanceOf(ataOf(share, bob.publicKey));
      await deposit(bob, vault, usdt, 50_000_000n);
      assert.equal(
        await balanceOf(ataOf(share, bob.publicKey)),
        bobShares + atLive
      );
      assertNavPerShareNotLower(clamped, await fetchVault(vault));

      // 하락은 동기화로 반영되지 않는다. 관리자가 반영할 때까지 예치를 받지 않는다
      const kept = await fetchVault(vault);
      await reserveInterest(opSave, pos[2].venueState, 20_000_000n, "writeOff");
      await syncPosition(vault, pos[2]);
      const held = await fetchVault(vault);
      const reserve2 = await ctoken.account.reserve.fetch(pos[2].venueState);
      const venueRate2 =
        ((big(reserve2.available) + big(reserve2.borrowed)) * RATE_SCALE) /
        big(reserve2.collateralSupply);
      assert.isTrue(venueRate2 < big(before.positions[2].rate));
      assert.equal(
        big(held.positions[2].rate),
        big(kept.positions[2].rate),
        "a sync must not lower the stored rate"
      );
      assert.equal(
        big(held.positions[2].peakRate),
        big(kept.positions[2].peakRate)
      );
      await expectError(deposit(bob, vault, usdt, 1_000_000n), "VenueRateFell");
      await expectError(
        recognizeLoss(mallory, pos[2], venueRate2),
        "Unauthorized"
      );
      await expectError(
        recognizeLoss(admin, pos[2], venueRate2 + 1n),
        "VenueRateBelowMinimum"
      );
      await recognizeLoss(admin, pos[2], venueRate2);
      const dropped = await fetchVault(vault);
      assert.equal(big(dropped.positions[2].rate), venueRate2);
      assert.equal(big(dropped.positions[2].peakRate), venueRate2);
      await deposit(bob, vault, usdt, 1_000_000n);
      await setApr(OPEN_APR);
      await sleep(1_500);
      await syncPosition(vault, pos[2]);
    });

    it("refuses deposits and venue withdrawals while a venue rate sits below its highest seen value", async () => {
      await syncAll();
      // Save형 USDT 준비금 교환비를 같은 트랜잭션 안에서 잠깐 낮춘다(손실 처리 → 예치 → 되돌림).
      // 낮아진 교환비로 지분 가격을 재면 싸게 산다
      const dip = 10_000_000n;
      const saveOp = (method: "writeOff" | "accrueInterest") =>
        ctoken.methods[method](bn(dip))
          .accountsPartial({
            operator: opSave.publicKey,
            reserve: pos[2].venueState,
          })
          .instruction();
      const depositIx = async () =>
        (await depositMethod(bob, vault, usdt, 20_000_000n)).instruction();
      const syncIx = await program.methods
        .syncPosition(pos[2].index)
        .accountsPartial({ vault, venueState: pos[2].venueState })
        .instruction();
      const send = async (ixs: TransactionInstruction[], signers: Keypair[]) =>
        sendAndConfirmTransaction(
          connection,
          new Transaction().add(...ixs),
          signers
        );
      await expectError(
        send(
          [
            await saveOp("writeOff"),
            await depositIx(),
            await saveOp("accrueInterest"),
          ],
          [bob, opSave]
        ),
        "VenueRateFell"
      );
      // 같은 트랜잭션에서 동기화를 먼저 불러도 저장값과 최고값은 내려가지 않는다
      await expectError(
        send(
          [
            await saveOp("writeOff"),
            syncIx,
            await depositIx(),
            await saveOp("accrueInterest"),
          ],
          [bob, opSave]
        ),
        "VenueRateFell"
      );
      // 앞선 트랜잭션에서 낮춘 채 동기화해 두어도 다음 예치의 기준은 그대로다
      const kept = await fetchVault(vault);
      await send(
        [await saveOp("writeOff"), syncIx, await saveOp("accrueInterest")],
        [bob, opSave]
      );
      const afterSync = await fetchVault(vault);
      assert.equal(
        big(afterSync.positions[2].rate),
        big(kept.positions[2].rate)
      );
      assert.equal(
        big(afterSync.positions[2].peakRate),
        big(kept.positions[2].peakRate)
      );
      await expectError(
        send(
          [
            await saveOp("writeOff"),
            await depositIx(),
            await saveOp("accrueInterest"),
          ],
          [bob, opSave]
        ),
        "VenueRateFell"
      );
      // 배분도 낮춘 교환비로는 하지 못한다(손실 전 저장값으로 새 영수증을 장부에 올린다)
      const allocIx = await venueOp(
        allocator,
        vault,
        pos[2],
        "allocate",
        1_000_000n
      ).instruction();
      await expectError(
        send(
          [await saveOp("writeOff"), allocIx, await saveOp("accrueInterest")],
          [bob, allocator, opSave]
        ),
        "VenueRateFell"
      );
      // 배분 담당의 회수도 낮춘 교환비로는 하지 못한다(같은 수량에 영수증을 더 태운다)
      const deallocIx = await venueOp(
        allocator,
        vault,
        pos[2],
        "deallocate",
        1_000_000n
      ).instruction();
      await expectError(
        send(
          [await saveOp("writeOff"), deallocIx, await saveOp("accrueInterest")],
          [bob, allocator, opSave]
        ),
        "VenueRateFell"
      );

      // 버퍼만 쓰는 상환은 막히지 않는다. 낮춘 교환비는 그 트랜잭션의 상환자 몫만 줄이고
      // 저장값은 그대로다
      const small = (await balanceOf(ataOf(share, bob.publicKey))) / 100n;
      await sendV0(
        [
          await saveOp("writeOff"),
          await redeemIx(bob, vault, small, [], false),
          await saveOp("accrueInterest"),
        ],
        [bob, opSave],
        table
      );
      assert.equal(
        big((await fetchVault(vault)).positions[2].rate),
        big(kept.positions[2].rate)
      );

      // 실제 손실(되돌리지 않음): 관리자가 반영하기 전에도 버퍼 상환은
      // min(저장값, 랜딩처 교환비)로 받는다. 먼저 나가는 사람이 손실을 피하지 못한다
      await reserveInterest(opSave, pos[2].venueState, dip, "writeOff");
      const lossState = await fetchVault(vault);
      const pay = await payRates();
      assert.isTrue(pay[2] < big(lossState.positions[2].rate));
      const payout = expectedRedeem(lossState, small, pay);
      assert.isTrue(payout[1] < expectedRedeem(lossState, small)[1]);
      const assets = [usdc, usdt, pyusd, usdy];
      const balancesBefore = await Promise.all(
        assets.map((a) => balanceOf(ataOf(a, bob.publicKey), a.programId))
      );
      await sendV0(
        [await redeemIx(bob, vault, small, [], false)],
        [bob],
        table
      );
      for (const [i, a] of assets.entries()) {
        assert.equal(
          await balanceOf(ataOf(a, bob.publicKey), a.programId),
          balancesBefore[i] + payout[i]
        );
      }
      assertPerShareNotLower(lossState, await fetchVault(vault));

      // 반영 전에는 예치를 받지 않고, 관리자가 반영하면 지금 교환비로 받는다
      await expectError(
        deposit(bob, vault, usdt, 20_000_000n),
        "VenueRateFell"
      );
      const live = (await liveRates())[2];
      await recognizeLoss(admin, pos[2], live);
      const before = await fetchVault(vault);
      const expected = expectedShares(
        before,
        assetValue(20_000_000n, USD, 6),
        await liveRates()
      );
      const bobShares = await balanceOf(ataOf(share, bob.publicKey));
      await deposit(bob, vault, usdt, 20_000_000n);
      assert.equal(
        await balanceOf(ataOf(share, bob.publicKey)),
        bobShares + expected
      );
      assertNavPerShareNotLower(before, await fetchVault(vault));
      // 되돌린 뒤 저장값이 랜딩처 값을 따라잡게 한다(다음 테스트의 정확한 비교를 위해)
      await reserveInterest(opSave, pos[2].venueState, dip);
      await syncAll();
      await syncAll();
    });

    it("redeems from the buffer while venues keep the rest", async () => {
      await syncAll();
      const before = await fetchVault(vault);
      const owned = await balanceOf(ataOf(share, bob.publicKey));
      const amount = owned / 10n;
      const payout = expectedRedeem(before, amount);
      const usdtBefore = await balanceOf(ataOf(usdt, bob.publicKey));
      const ix = await redeemIx(bob, vault, amount, [], false, payout);
      await sendAndConfirmTransaction(connection, new Transaction().add(ix), [
        bob,
      ]);
      const after = await fetchVault(vault);
      assert.equal(
        await balanceOf(ataOf(usdt, bob.publicKey)),
        usdtBefore + payout[1]
      );
      for (const [index, slot] of after.assets.entries()) {
        assert.equal(
          big(slot.balance),
          big(before.assets[index].balance) - payout[index]
        );
      }
      // 랜딩처 포지션은 그대로
      assert.deepEqual(
        after.positions.map((p) => big(p.units)),
        before.positions.map((p) => big(p.units))
      );
      // 몫은 버퍼가 아니라 보유량(버퍼 + 포지션) 기준이다
      assert.isTrue(
        payout[0] >
          (big(before.assets[0].balance) * amount) / big(before.totalShares)
      );
      assertPerShareNotLower(before, after);
      await assertBooksCovered(vault, pos);
    });

    it("requires every position's venue state, so a redeem cannot skip a fresh rate", async () => {
      const state = await fetchVault(vault);
      const accounts = await redeemAccounts(connection, state, bob.publicKey);
      const ix = await program.methods
        .redeem(bn(1_000_000n), [])
        .accountsPartial({
          user: bob.publicKey,
          vault,
          shareMint: share.mint,
          userShare: ataOf(share, bob.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
          token2022Program: TOKEN_2022_PROGRAM_ID,
        })
        .remainingAccounts(accounts.slice(0, 12))
        .instruction();
      await expectError(
        sendAndConfirmTransaction(connection, new Transaction().add(ix), [bob]),
        "InvalidRemainingAccounts"
      );
      // 상태 계정 순서를 바꾸면 거절
      const swapped = [
        ...accounts.slice(0, 12),
        accounts[13],
        accounts[12],
        ...accounts.slice(14),
      ];
      const ix2 = await program.methods
        .redeem(bn(1_000_000n), [])
        .accountsPartial({
          user: bob.publicKey,
          vault,
          shareMint: share.mint,
          userShare: ataOf(share, bob.publicKey),
          tokenProgram: TOKEN_PROGRAM_ID,
          token2022Program: TOKEN_2022_PROGRAM_ID,
        })
        .remainingAccounts(swapped)
        .instruction();
      await expectError(
        sendAndConfirmTransaction(connection, new Transaction().add(ix2), [
          bob,
        ]),
        "VenueAccountMismatch"
      );
    });

    /** 큰 상환: USDC 몫이 버퍼보다 `excess`만큼 크고, 다른 자산은 버퍼로 낼 수 있는 지분 수. */
    async function bigRedeemAmount(
      user = alice,
      excess = 30_000_000n
    ): Promise<bigint> {
      const state = await fetchVault(vault);
      const total = big(state.totalShares);
      const owned = await balanceOf(ataOf(share, user.publicKey));
      const amount =
        ((big(state.assets[0].balance) + excess) * total) /
          holdingOf(state, 0) +
        1n;
      assert.isTrue(owned >= amount, "redeemer holds enough shares");
      const payout = expectedRedeem(state, amount);
      assert.isTrue(
        payout[0] > big(state.assets[0].balance),
        "USDC must be short"
      );
      for (const index of [1, 2, 3]) {
        assert.isTrue(payout[index] <= big(state.assets[index].balance));
      }
      return amount;
    }

    it("refuses a plain redeem that the buffer cannot pay", async () => {
      await syncAll();
      const amount = await bigRedeemAmount();
      const ix = await redeemIx(alice, vault, amount, [], false);
      await expectError(sendV0([ix], [alice], table), "InsufficientBuffer");
      // 랜딩처 경로라도 leg가 없으면 낼 수 없다
      const ix2 = await redeemIx(alice, vault, amount, [], true);
      await expectError(sendV0([ix2], [alice], table), "InsufficientLiquidity");
    });

    it("pulls the shortfall from a venue when the buffer runs short", async () => {
      await syncAll();
      const amount = await bigRedeemAmount();
      const before = await fetchVault(vault);
      const reserve = await ctoken.account.reserve.fetch(pos[0].venueState);
      const total = big(reserve.available) + big(reserve.borrowed);
      const supply = big(reserve.collateralSupply);
      const owed = expectedRedeem(before, amount);
      const shortfall = owed[0] - big(before.assets[0].balance);
      const units = (shortfall * supply + total - 1n) / total; // 올림
      const received = (units * total) / supply;
      const p0 = before.positions[0];
      // 장부 감소는 빼낸 영수증의 저장값 가치, 올림
      const drop = unitsValue(units, big(p0.rate), true);
      const loss = drop > received ? drop - received : 0n;
      const usdcBefore = await balanceOf(ataOf(usdc, alice.publicKey));

      const ix = await redeemIx(
        alice,
        vault,
        amount,
        legMetas(
          pos[0],
          ataOf(
            {
              mint: pos[0].receiptMint,
              programId: TOKEN_PROGRAM_ID,
              decimals: 6,
            },
            alice.publicKey
          )
        ),
        true
      );
      await sendV0([ix], [alice], table);
      const after = await fetchVault(vault);

      assert.equal(big(after.positions[0].units), big(p0.units) - units);
      // 랜딩처 반올림 손실(0 또는 1단위)은 상환자가 낸다
      assert.isTrue(loss <= 1n);
      assert.equal(
        await balanceOf(ataOf(usdc, alice.publicKey)),
        usdcBefore + owed[0] - loss
      );
      assert.equal(
        big(after.assets[0].balance),
        big(before.assets[0].balance) + received - (owed[0] - loss)
      );
      assertPerShareNotLower(before, after);
      await assertBooksCovered(vault, pos);
    });

    it("keeps NAV when a venue hits 100% utilization and pays the blocked part in cTokens", async () => {
      // Kamino형 USDC 준비금의 가용 유동성을 운영자가 모두 빌려 간다(사용률 100%)
      const reserveBefore = await ctoken.account.reserve.fetch(
        pos[0].venueState
      );
      await reserveBorrow(
        opKamino,
        usdc,
        pos[0].venueState,
        big(reserveBefore.available)
      );
      let repaid = false;
      try {
        const navBefore = navOf(await fetchVault(vault));
        await syncAll();
        const before = await fetchVault(vault);
        assert.equal(big(before.positions[0].available), 0n);
        assert.equal(
          navOf(before),
          navBefore,
          "utilization alone does not move NAV"
        );

        // 랜딩처가 막혀 있어도 버퍼로 낼 수 있는 상환은 그대로 된다(버퍼는 marginfi형에서 채운다)
        await venueOp(
          allocator,
          vault,
          pos[3],
          "deallocate",
          100_000_000n
        ).rpc();
        const small = (await balanceOf(ataOf(share, carol.publicKey))) / 20n;
        const smallIx = await redeemIx(carol, vault, small, [], false);
        await sendV0([smallIx], [carol], table);

        // 앞선 상환들로 줄어든 PYUSD·USDT 버퍼를 채워, 아래 상환에서 USDC만 모자라게 한다
        const s1 = await fetchVault(vault);
        for (const p of [pos[1], pos[2]]) {
          await venueOp(
            allocator,
            vault,
            p,
            "deallocate",
            big(s1.positions[p.index].units) / 2n
          ).rpc();
        }

        // 대출 이자로 랜딩처 교환비가 오르지만 상승 속도 상한(연 0.01%)에 눌려 저장된 값은
        // 뒤처진다. in-kind 영수증은 저장된 값이 아니라 랜딩처의 지금 교환비로 센다.
        await setApr(1);
        await reserveInterest(opKamino, pos[0].venueState, 5_000_000n);
        try {
          // 버퍼가 모자란 상환: 남는 USDC 몫은 Kamino형 cToken으로 받는다
          await syncAll();
          const state = await fetchVault(vault);
          const { total, supply } = await venueBook(pos[0]);
          assert.isTrue(
            big(state.positions[0].rate) < (total * RATE_SCALE) / supply,
            "the stored rate lags the venue"
          );
          const amount = await bigRedeemAmount();
          const idle = big(state.assets[0].balance);
          const p0 = state.positions[0];
          const cAccount = ataOf(
            {
              mint: pos[0].receiptMint,
              programId: TOKEN_PROGRAM_ID,
              decimals: 6,
            },
            alice.publicKey
          );
          const cBefore = await balanceOf(cAccount);
          const usdcBefore = await balanceOf(ataOf(usdc, alice.publicKey));

          const ix = await redeemIx(
            alice,
            vault,
            amount,
            legMetas(pos[0], cAccount),
            true
          );
          await sendV0([ix], [alice], table);
          const after = await fetchVault(vault);

          // 상환 명령이 그 자리에서 맞춘 교환비로 계산한 상환 전 상태
          const synced = {
            ...state,
            positions: state.positions.map((p, i) => ({
              ...p,
              rate: after.positions[i].rate,
            })),
          } as VaultAccount;
          const owed = expectedRedeem(synced, amount);
          const shortfall = owed[0] - idle;
          const rate = big(after.positions[0].rate);
          const drop = (units: bigint) => unitsValue(units, rate, true);
          let k = (shortfall * supply) / total;
          if (k > big(p0.units)) k = big(p0.units);
          const worth = (k * total) / supply;
          const settled = worth > drop(k) ? worth : drop(k);

          assert.equal(await balanceOf(cAccount), cBefore + k);
          // 저장된(눌린) 교환비로 셌다면 영수증을 더 많이 줬다
          assert.isTrue(
            (shortfall * RATE_SCALE) / rate > k,
            "in-kind receipts are counted at the venue rate"
          );
          // 현금은 버퍼 전부, 나머지는 영수증. 영수증 두 단위 가치 + 1 안의 끝수만 금고에 남는다
          assert.equal(
            await balanceOf(ataOf(usdc, alice.publicKey)),
            usdcBefore + idle
          );
          const oneUnit = (total + supply - 1n) / supply;
          assert.isTrue(shortfall - settled <= 2n * oneUnit + 1n);
          assert.equal(big(after.assets[0].balance), 0n);
          assert.equal(big(after.positions[0].units), big(p0.units) - k);
          assertPerShareNotLower(synced, after);
          await assertBooksCovered(vault, pos);

          // 같은 트랜잭션 안에서 랜딩처 교환비를 잠깐 낮추면(손실 처리 → 상환 → 되돌림)
          // 낮아진 교환비로 영수증을 더 받아 갈 수 있으므로 leg를 거절한다
          const amount2 =
            (await balanceOf(ataOf(share, alice.publicKey))) / 50n;
          const dip = 20_000_000n;
          const kaminoOp = (method: "writeOff" | "accrueInterest") =>
            ctoken.methods[method](bn(dip))
              .accountsPartial({
                operator: opKamino.publicKey,
                reserve: pos[0].venueState,
              })
              .instruction();
          const ix2 = await redeemIx(
            alice,
            vault,
            amount2,
            legMetas(pos[0], cAccount),
            true
          );
          await expectError(
            sendV0(
              [
                await kaminoOp("writeOff"),
                ix2,
                await kaminoOp("accrueInterest"),
              ],
              [alice, opKamino],
              table
            ),
            "VenueRateFell"
          );
          // 대출이 상환되면 받은 cToken으로 랜딩처에서 직접 USDC를 뺄 수 있다
          await reserveBorrow(
            opKamino,
            usdc,
            pos[0].venueState,
            big(reserveBefore.available),
            "repay"
          );
          repaid = true;
          const usdcMid = await balanceOf(ataOf(usdc, alice.publicKey));
          await ctokenMove(
            alice.publicKey,
            alice,
            usdc,
            pos[0].venueState,
            "withdraw",
            k
          );
          // 받은 영수증은 상환 때 몫에서 뺀 랜딩처 가치 그대로 갚힌다
          assert.equal(
            await balanceOf(ataOf(usdc, alice.publicKey)),
            usdcMid + worth
          );
        } finally {
          // 눌리거나 낮아진 저장값이 랜딩처 값을 따라잡게 한다(다음 테스트의 정확한 비교를 위해)
          await setApr(OPEN_APR);
          await syncAll();
          await syncAll();
        }
      } finally {
        // 단언이 실패해도 다음 테스트가 막힌 준비금을 물려받지 않게 갚는다
        if (!repaid) {
          await reserveBorrow(
            opKamino,
            usdc,
            pos[0].venueState,
            big(reserveBefore.available),
            "repay"
          );
        }
      }
    });

    it("refuses to pay a blocked marginfi-like position in kind; a smaller redeem still passes", async () => {
      // USDC 버퍼를 다시 채운다(Kamino형에서 회수)
      const s0 = await fetchVault(vault);
      await venueOp(
        allocator,
        vault,
        pos[0],
        "deallocate",
        big(s0.positions[0].units) / 2n
      ).rpc();
      const bank = await shares.account.bank.fetch(pos[3].venueState);
      await bankBorrow(opMrgn, usdc, pos[3].venueState, big(bank.available));
      try {
        await syncAll();
        const state = await fetchVault(vault);
        assert.equal(big(state.positions[3].available), 0n);
        // 버퍼를 넘는 USDC 몫 + 막힌 몫형 leg → 거절(다른 자산은 버퍼로 낼 수 있는 크기)
        const idle = big(state.assets[0].balance);
        const total = big(state.totalShares);
        const amount = await bigRedeemAmount(bob, 10_000_000n);
        const ix = await redeemIx(
          bob,
          vault,
          amount,
          legMetas(pos[3], pos[3].venueState),
          true
        );
        await expectError(sendV0([ix], [bob], table), "InsufficientLiquidity");
        // 버퍼 안의 상환은 된다
        const fits = (idle * total) / holdingOf(state, 0) / 2n;
        const before = await fetchVault(vault);
        const ix2 = await redeemIx(
          bob,
          vault,
          fits,
          legMetas(pos[3], pos[3].venueState),
          true
        );
        await sendV0([ix2], [bob], table);
        assertPerShareNotLower(before, await fetchVault(vault));
      } finally {
        await bankBorrow(
          opMrgn,
          usdc,
          pos[3].venueState,
          big(bank.available),
          "repay"
        );
      }
    });

    it("values an impaired position at zero so early redeemers cannot take the buffer at book value", async () => {
      await syncAll();
      const before = await fetchVault(vault);
      const impair = (flag: boolean) =>
        program.methods
          .setPositionImpaired(3, flag)
          .accountsPartial({ admin: admin.publicKey, vault })
          .signers([admin])
          .rpc();
      await expectError(
        program.methods
          .setPositionImpaired(3, true)
          .accountsPartial({ admin: mallory.publicKey, vault })
          .signers([mallory])
          .rpc(),
        "Unauthorized"
      );
      await impair(true);
      // 손상 표시 중에는 예치를 받지 않는다(회수 이익이 새 예치자에게 가지 않게)
      await expectError(
        deposit(alice, vault, usdc, 1_000_000n),
        "PositionImpaired"
      );
      const impaired = await fetchVault(vault);
      const p3Value = assetValue(
        unitsValue(
          big(before.positions[3].units),
          big(before.positions[3].rate)
        ),
        USD,
        6
      );
      assert.isTrue(navOf(before) - navOf(impaired) >= p3Value - 1n);
      const view = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      assert.equal(big(view.navUsd), navOf(impaired));

      await expectError(
        venueOp(allocator, vault, pos[3], "allocate", 1_000_000n).rpc(),
        "PositionImpaired"
      );
      await expectError(syncPosition(vault, pos[3]), "PositionImpaired");

      // 상환 몫은 손상 포지션을 뺀 보유량 기준
      const amount = (await balanceOf(ataOf(share, dave.publicKey))) / 10n;
      const payout = expectedRedeem(impaired, amount);
      assert.isTrue(payout[0] < expectedRedeem(before, amount)[0]);
      const usdcBefore = await balanceOf(ataOf(usdc, dave.publicKey));
      const ix = await redeemIx(dave, vault, amount, [], false);
      await sendV0([ix], [dave], table);
      assert.equal(
        await balanceOf(ataOf(usdc, dave.publicKey)),
        usdcBefore + payout[0]
      );

      // 회수: 배분 담당이 손상 포지션을 빼 오면 그 가치가 지금 보유자에게 돌아온다
      const mid = await fetchVault(vault);
      await venueOp(
        allocator,
        vault,
        pos[3],
        "deallocate",
        big(mid.positions[3].units)
      ).rpc();
      const recovered = await fetchVault(vault);
      assert.equal(big(recovered.positions[3].units), 0n);
      assert.isTrue(navOf(recovered) > navOf(mid));
      await impair(false);
      await assertBooksCovered(vault, pos);

      // 영수증이 0인 포지션은 랜딩처 교환비가 내려가도 예치를 막지 않는다(동기화가 저장값과
      // 최고값을 지금 값으로 맞춘다)
      const bankOp = (method: "writeOff" | "accrueInterest") =>
        shares.methods[method](bn(1_000_000n))
          .accountsPartial({
            operator: opMrgn.publicKey,
            bank: pos[3].venueState,
          })
          .signers([opMrgn])
          .rpc();
      await bankOp("writeOff");
      await deposit(alice, vault, usdc, 1_000_000n);
      const reset = await fetchVault(vault);
      const live3 = (await liveRates())[3];
      assert.isTrue(live3 < big(recovered.positions[3].peakRate));
      assert.equal(big(reset.positions[3].peakRate), live3);
      assert.equal(big(reset.positions[3].rate), live3);
      await bankOp("accrueInterest");
      await syncAll();
      await syncAll();
    });

    it("keeps holdings per share, caps and buffers through a mixed sequence of operations", async () => {
      // 결정적 의사난수로 예치, 배분, 회수, 상환을 섞는다. 가격은 바꾸지 않는다.
      let seed = 20261209n;
      const next = (limit: bigint) => {
        seed = (seed * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n;
        return (seed >> 16n) % limit;
      };
      const depositors: [Keypair, Asset][] = [
        [alice, usdc],
        [bob, usdt],
        [carol, pyusd],
        [dave, usdy],
      ];
      for (let step = 0; step < 10; step += 1) {
        await syncAll();
        const before = await fetchVault(vault);
        const op = Number(next(4n));
        if (op === 0) {
          const [user, asset] = depositors[Number(next(4n))];
          const amount = 1_000_000n + next(50_000_000n);
          try {
            await deposit(user, vault, asset, amount);
          } catch (error) {
            // USDY 비중 한도에 걸리는 예치는 건너뛴다
            if (!String(error).includes("WeightCapExceeded")) throw error;
          }
          assertNavPerShareNotLower(before, await fetchVault(vault));
        } else if (op === 1) {
          const p = pos[[0, 1, 2][Number(next(3n))]];
          const slotIndex = before.positions[p.index].assetIndex;
          const amount =
            1_000_000n + next(big(before.assets[slotIndex].balance) / 4n + 1n);
          try {
            await venueOp(allocator, vault, p, "allocate", amount).rpc();
            assertCapsAndBuffers(await fetchVault(vault));
          } catch (error) {
            const text = String(error);
            if (
              !text.includes("VenueCapExceeded") &&
              !text.includes("BufferBelowTarget")
            )
              throw error;
          }
        } else if (op === 2) {
          const p = pos[[0, 1, 2, 3][Number(next(4n))]];
          const units = big(before.positions[p.index].units) / 5n;
          if (units > 0n) {
            await venueOp(allocator, vault, p, "deallocate", units).rpc();
            const after = await fetchVault(vault);
            assert.isTrue(navOf(before) - navOf(after) <= 1n);
          }
        } else {
          const [user] = depositors[Number(next(4n))];
          const owned = await balanceOf(ataOf(share, user.publicKey));
          const amount = owned / (2n + next(8n));
          if (amount === 0n) continue;
          const owed = expectedRedeem(before, amount);
          const assets = [usdc, usdt, pyusd, usdy];
          const short = new Set(
            owed.flatMap((o, i) =>
              o > big(before.assets[i].balance) ? [i] : []
            )
          );
          const legs = pos
            .filter((p) => short.has(assets.indexOf(p.asset)))
            .flatMap((p) =>
              legMetas(
                p,
                p.kind === "ctoken"
                  ? ataOf(
                      {
                        mint: p.receiptMint,
                        programId: TOKEN_PROGRAM_ID,
                        decimals: 6,
                      },
                      user.publicKey
                    )
                  : p.venueState
              )
            );
          const ix = await redeemIx(user, vault, amount, legs, legs.length > 0);
          await sendV0([ix], [user], table);
          assertPerShareNotLower(before, await fetchVault(vault));
        }
        await assertBooksCovered(vault, pos);
      }
    });
  });

  // ============================================== exchange rate validity

  describe("staple-usd: exchange rate validity window", () => {
    const admin = Keypair.generate();
    const operator = Keypair.generate();
    const erin = Keypair.generate();
    const vault = vaultPda(program.programId, admin.publicKey);
    const MAX_AGE_SECS = 4;
    let usdc: Asset;
    let p: Pos;

    before(async () => {
      await fund(admin, operator, erin);
      usdc = await newAsset(6);
      await give(usdc, erin.publicKey, 1_000_000_000n);
      const r = await openReserve(operator, usdc, 100_000_000n, 0n, 0n);
      await program.methods
        .initializeBasket({
          maxPriceAgeSecs: MAX_AGE_SECS,
          name: "staple-usd-t",
          numeraire: { usd: {} },
          allocator: admin.publicKey,
          bufferBps: 1_000,
          maxRateAprBps: OPEN_APR,
        })
        .accountsPartial({ admin: admin.publicKey })
        .signers([admin])
        .rpc();
      await registerAsset(admin, vault, usdc, USD);
      await program.methods
        .registerVenue({ mockCToken: {} }, 10_000, "kamino-like")
        .accountsPartial({ admin: admin.publicKey, vault })
        .signers([admin])
        .rpc();
      p = {
        index: 0,
        venueIndex: 0,
        kind: "ctoken",
        asset: usdc,
        operator,
        venueProgram: ctoken.programId,
        venueState: r.reserve,
        venueLiquidity: r.supply,
        receiptMint: r.collateral.mint,
        receipt: receiptPda(program.programId, vault, r.reserve),
        staging: stagingPda(program.programId, vault, r.reserve),
        authority: venueAuthorityPda(program.programId, vault, 0),
      };
      await program.methods
        .addCtokenPosition(0)
        .accountsPartial({
          admin: admin.publicKey,
          vault,
          assetMint: usdc.mint,
          venueState: p.venueState,
          receiptMint: p.receiptMint,
          venueAuthority: p.authority,
          receipt: p.receipt,
          staging: p.staging,
          assetTokenProgram: TOKEN_PROGRAM_ID,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([admin])
        .rpc();
      await deposit(erin, vault, usdc, 100_000_000n);
      await venueOp(admin, vault, p, "allocate", 50_000_000n).rpc();
    });

    it("requires every venue state on deposit, and reports a stale rate in nav", async () => {
      await sleep((MAX_AGE_SECS + 2) * 1000);
      await program.methods
        .setPrice(usdc.mint, bn(USD))
        .accountsPartial({ admin: admin.publicKey, vault })
        .signers([admin])
        .rpc();
      // 예치자가 동기화를 건너뛰고 오래된(낮을 수 있는) 교환비를 고르지 못한다
      await expectError(
        deposit(erin, vault, usdc, 1_000_000n, { skipVenues: true }),
        "InvalidVenueStates"
      );
      const view = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      assert.isTrue(view.stale);
      // 상태 계정을 넘기면 그 자리에서 동기화하고 받는다
      const before = await fetchVault(vault);
      await deposit(erin, vault, usdc, 1_000_000n);
      const after = await fetchVault(vault);
      assert.isTrue(
        big(after.positions[0].rateUpdatedAt) >
          big(before.positions[0].rateUpdatedAt)
      );
    });

    it("still redeems while rates are stale, because redeem reads them in place", async () => {
      await sleep((MAX_AGE_SECS + 2) * 1000);
      const share = shareOf(vault);
      const before = await fetchVault(vault);
      const amount = (await balanceOf(ataOf(share, erin.publicKey))) / 10n;
      const ix = await redeemIx(erin, vault, amount, [], false);
      await sendAndConfirmTransaction(connection, new Transaction().add(ix), [
        erin,
      ]);
      const after = await fetchVault(vault);
      assert.isTrue(
        big(after.positions[0].rateUpdatedAt) >
          big(before.positions[0].rateUpdatedAt)
      );
      assertPerShareNotLower(before, after);
    });
  });

  // ================================================================ staple-sol

  describe("staple-sol: SOL and LST basket", () => {
    const admin = Keypair.generate();
    const sam = Keypair.generate();
    const lena = Keypair.generate();
    const mallory = Keypair.generate();
    const vault = vaultPda(program.programId, admin.publicKey);
    const share = shareOf(vault);
    const wsol: Asset = {
      mint: NATIVE_MINT,
      programId: TOKEN_PROGRAM_ID,
      decimals: 9,
    };
    let jito: Asset, msol: Asset, inf: Asset;
    const SOL_UNITS = 1_000_000_000n;

    async function wrap(user: Keypair, lamports: bigint) {
      const account = await openAta(wsol, user.publicKey);
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: user.publicKey,
            toPubkey: account,
            lamports: Number(lamports),
          }),
          createSyncNativeInstruction(account)
        ),
        [user]
      );
    }

    const setPrice = (asset: Asset, price: bigint) =>
      program.methods
        .setPrice(asset.mint, bn(price))
        .accountsPartial({ admin: admin.publicKey, vault })
        .signers([admin])
        .rpc();

    before(async () => {
      await fund(admin, sam, lena, mallory);
      jito = await newAsset(9);
      msol = await newAsset(9);
      inf = await newAsset(9, TOKEN_2022_PROGRAM_ID);
      for (const user of [sam, lena]) {
        await give(jito, user.publicKey, 50n * SOL_UNITS);
        await give(msol, user.publicKey, 50n * SOL_UNITS);
        await give(inf, user.publicKey, 50n * SOL_UNITS);
        await openAta(wsol, user.publicKey);
      }
    });

    it("creates staple-sol as a separate vault with a SOL numeraire and its own share mint", async () => {
      await program.methods
        .initializeBasket({
          maxPriceAgeSecs: 3600,
          name: "staple-sol",
          numeraire: { sol: {} },
          allocator: admin.publicKey,
          bufferBps: 0,
          maxRateAprBps: 2_000,
        })
        .accountsPartial({ admin: admin.publicKey })
        .signers([admin])
        .rpc();
      const state = await fetchVault(vault);
      assert.equal(nameOf(state.name), "staple-sol");
      assert.deepEqual(state.numeraire, { sol: {} });
      const usdVault = vaultPda(
        program.programId,
        (await program.account.vault.all()).find(
          (v) => nameOf(v.account.name) === "staple-usd"
        )!.account.admin
      );
      assert.isFalse(vault.equals(usdVault));
      assert.isFalse(share.mint.equals(shareOf(usdVault).mint));

      // 가격은 SOL 기준: wSOL 1.0, LST는 교환비
      await registerAsset(admin, vault, wsol, ONE_SOL);
      await registerAsset(admin, vault, jito, 112_000_000n, 4_000); // JitoSOL 1.12
      await registerAsset(admin, vault, msol, 125_000_000n, 4_000); // mSOL 1.25
      await registerAsset(admin, vault, inf, 130_000_000n, 4_000); // INF 1.30 (Token-2022)
      assert.lengthOf((await fetchVault(vault)).assets, 4);
    });

    it("mints 1 staple-sol per SOL on the first deposit and values LSTs at their exchange rate", async () => {
      await wrap(sam, 10n * SOL_UNITS);
      await deposit(sam, vault, wsol, 10n * SOL_UNITS);
      let state = await fetchVault(vault);
      assert.equal(big(state.totalShares), 10_000_000n); // 10 SOL × 10^6
      assert.equal(
        await balanceOf(ataOf(share, sam.publicKey)),
        10_000_000n - DEAD_SHARES
      );

      const before = state;
      const expected = expectedShares(
        before,
        assetValue(3n * SOL_UNITS, 112_000_000n, 9)
      );
      await deposit(lena, vault, jito, 3n * SOL_UNITS); // 3 JitoSOL = 3.36 SOL
      state = await fetchVault(vault);
      assert.equal(await balanceOf(ataOf(share, lena.publicKey)), expected);
      await deposit(lena, vault, msol, 2n * SOL_UNITS);
      await deposit(lena, vault, inf, 2n * SOL_UNITS);
      state = await fetchVault(vault);
      // 10 + 3.36 + 2.5 + 2.6 = 18.46 SOL
      assert.equal(navOf(state), 18_460_000n);
      assertNavPerShareNotLower(before, state);
    });

    it("rejects assets of the other basket", async () => {
      // staple-usd의 USDC와 그 금고의 보관 계정을 staple-sol에 넣으려 하면 거절
      const usdVault = (await program.account.vault.all()).find(
        (v) => nameOf(v.account.name) === "staple-usd"
      )!;
      const usdc: Asset = {
        mint: usdVault.account.assets[0].mint,
        programId: TOKEN_PROGRAM_ID,
        decimals: 6,
      };
      await give(usdc, mallory.publicKey, 1_000_000n);
      await openAta(shareOf(vault), mallory.publicKey);
      await expectError(
        program.methods
          .deposit(bn(1_000_000n), bn(0n))
          .accountsPartial({
            user: mallory.publicKey,
            vault,
            assetMint: usdc.mint,
            reserve: usdVault.account.assets[0].reserve,
            userAsset: ataOf(usdc, mallory.publicKey),
            shareMint: share.mint,
            userShare: ataOf(share, mallory.publicKey),
            assetTokenProgram: TOKEN_PROGRAM_ID,
            shareTokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([mallory])
          .rpc(),
        "AssetNotRegistered"
      );
    });

    it("raises the staple-sol price as LST exchange rates rise", async () => {
      const view = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      await setPrice(jito, 112_100_000n); // 1.12 → 1.121
      await setPrice(msol, 125_100_000n);
      const after = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      assert.isTrue(big(after.navUsd) > big(view.navUsd));
      assert.isTrue(big(after.sharePriceUsd) > big(view.sharePriceUsd));
      assert.isTrue(
        big(after.sharePriceUsd) > 1_000_000n,
        "1 staple-sol is now worth more than 1 SOL"
      );
    });

    it("caps how far one price update can move an LST rate", async () => {
      const guard = (asset: Asset, bps: number, signer = admin) =>
        program.methods
          .setPriceGuard(asset.mint, bps)
          .accountsPartial({ admin: signer.publicKey, vault })
          .signers([signer])
          .rpc();
      await expectError(guard(jito, 100, mallory), "Unauthorized");
      await guard(jito, 100); // 한 번에 1%까지
      await expectError(setPrice(jito, 120_000_000n), "PriceMoveTooLarge"); // +7%
      await expectError(setPrice(jito, 100_000_000n), "PriceMoveTooLarge"); // −11%
      await setPrice(jito, 113_000_000n); // +0.8%
      const state = await fetchVault(vault);
      assert.equal(big(state.assets[1].price), 113_000_000n);
      assert.equal(state.maxPriceMoveBps[1], 100);
      // 가드가 없는 자산은 그대로
      await setPrice(msol, 140_000_000n);
      await setPrice(msol, 125_100_000n);
    });

    it("redeems wSOL and every LST pro rata without touching prices", async () => {
      const before = await fetchVault(vault);
      const amount = (await balanceOf(ataOf(share, lena.publicKey))) / 2n;
      const payout = expectedRedeem(before, amount);
      const jitoBefore = await balanceOf(ataOf(jito, lena.publicKey));
      const infBefore = await balanceOf(
        ataOf(inf, lena.publicKey),
        TOKEN_2022_PROGRAM_ID
      );
      const wsolBefore = await balanceOf(ataOf(wsol, lena.publicKey));
      const ix = await redeemIx(lena, vault, amount, [], false, payout);
      await sendAndConfirmTransaction(connection, new Transaction().add(ix), [
        lena,
      ]);
      const after = await fetchVault(vault);
      assert.equal(
        await balanceOf(ataOf(jito, lena.publicKey)),
        jitoBefore + payout[1]
      );
      assert.equal(
        await balanceOf(ataOf(inf, lena.publicKey), TOKEN_2022_PROGRAM_ID),
        infBefore + payout[3]
      );
      assert.equal(
        await balanceOf(ataOf(wsol, lena.publicKey)),
        wsolBefore + payout[0]
      );
      assert.deepEqual(
        after.assets.map((s) => big(s.price)),
        before.assets.map((s) => big(s.price))
      );
      assertPerShareNotLower(before, after);
      assertNavPerShareNotLower(before, after);
    });
  });
});

// STAPLE 금고 통합 테스트. 로컬 validator에서 돈다(`anchor test`).
//
// 다루는 것: 예치, 상환, NAV, 권한, 반올림 경계, 한도, 가격 유효 시간,
// Token-2022 자산(전송 수수료 포함), 슬롯 8개를 채운 금고의 상환, 시연용 모의 토큰 faucet.

import * as anchor from "@anchor-lang/core";
import { AnchorError, Program } from "@anchor-lang/core";
import {
  AccountMeta,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotent,
  createInitializeMintInstruction,
  createInitializeTransferFeeConfigInstruction,
  createMint,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint,
  getMintLen,
  mintTo,
  transferChecked,
} from "@solana/spl-token";
import { assert } from "chai";
import { StapleVault } from "../target/types/staple_vault";
import {
  DEAD_SHARES,
  VaultAccount,
  assetValue,
  big,
  bn,
  expectedRedeem,
  expectedShares,
  faucetClaimPda,
  faucetPda,
  navOf,
  redeemAccounts,
  reservePda,
  shareMintPda,
  vaultPda,
} from "../client/staple";

type Asset = { mint: PublicKey; programId: PublicKey; decimals: number };

const USD = 100_000_000n; // 1.00 USD, 10^8 단위
const NO_PYTH_FEED = Array(32).fill(0);
const FULL_WEIGHT = 10_000;

describe("staple_vault", () => {
  anchor.setProvider(anchor.AnchorProvider.env());
  const provider = anchor.getProvider() as anchor.AnchorProvider;
  const connection = provider.connection;
  const program = anchor.workspace.stapleVault as Program<StapleVault>;
  const admin = (provider.wallet as anchor.Wallet).payer;

  const alice = Keypair.generate();
  const bob = Keypair.generate();
  const mallory = Keypair.generate();

  const vault = vaultPda(program.programId, admin.publicKey);
  const shareMint = shareMintPda(program.programId, vault);

  let usdc: Asset;
  let bplr: Asset;

  // ---------------------------------------------------------------- helpers

  async function fund(...keypairs: Keypair[]): Promise<void> {
    const transaction = new Transaction();
    for (const keypair of keypairs) {
      transaction.add(
        SystemProgram.transfer({
          fromPubkey: admin.publicKey,
          toPubkey: keypair.publicKey,
          lamports: 2_000_000_000,
        })
      );
    }
    await sendAndConfirmTransaction(connection, transaction, [admin]);
  }

  async function newAsset(
    decimals: number,
    programId = TOKEN_PROGRAM_ID
  ): Promise<Asset> {
    const mint = await createMint(
      connection,
      admin,
      admin.publicKey,
      null,
      decimals,
      undefined,
      undefined,
      programId
    );
    return { mint, programId, decimals };
  }

  /** 전송할 때마다 `feeBps`만큼 수수료를 떼는 Token-2022 자산. */
  async function newFeeAsset(decimals: number, feeBps: number): Promise<Asset> {
    const mint = Keypair.generate();
    const space = getMintLen([ExtensionType.TransferFeeConfig]);
    const lamports = await connection.getMinimumBalanceForRentExemption(space);
    const transaction = new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: admin.publicKey,
        newAccountPubkey: mint.publicKey,
        space,
        lamports,
        programId: TOKEN_2022_PROGRAM_ID,
      }),
      createInitializeTransferFeeConfigInstruction(
        mint.publicKey,
        admin.publicKey,
        admin.publicKey,
        feeBps,
        BigInt("1000000000000000"),
        TOKEN_2022_PROGRAM_ID
      ),
      createInitializeMintInstruction(
        mint.publicKey,
        decimals,
        admin.publicKey,
        null,
        TOKEN_2022_PROGRAM_ID
      )
    );
    await sendAndConfirmTransaction(connection, transaction, [admin, mint]);
    return { mint: mint.publicKey, programId: TOKEN_2022_PROGRAM_ID, decimals };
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
      admin,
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
      admin,
      asset.mint,
      account,
      admin,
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

  const shares: Asset = {
    mint: shareMint,
    programId: TOKEN_PROGRAM_ID,
    decimals: 6,
  };

  function shareAsset(vaultKey: PublicKey): Asset {
    return {
      mint: shareMintPda(program.programId, vaultKey),
      programId: TOKEN_PROGRAM_ID,
      decimals: 6,
    };
  }

  function registerAsset(
    signer: Keypair,
    vaultKey: PublicKey,
    asset: Asset,
    options: {
      price: bigint;
      depositCap?: bigint;
      maxWeightBps?: number;
      isRwa?: boolean;
    }
  ) {
    return program.methods
      .registerAsset({
        price: bn(options.price),
        depositCap: bn(options.depositCap ?? 10n ** 18n),
        maxWeightBps: options.maxWeightBps ?? FULL_WEIGHT,
        pythFeedId: NO_PYTH_FEED,
        isRwa: options.isRwa ?? false,
      })
      .accountsPartial({
        admin: signer.publicKey,
        vault: vaultKey,
        assetMint: asset.mint,
        reserve: reservePda(program.programId, vaultKey, asset.mint),
        tokenProgram: asset.programId,
      })
      .signers([signer])
      .rpc();
  }

  function deposit(
    user: Keypair,
    vaultKey: PublicKey,
    asset: Asset,
    amount: bigint,
    options: { minSharesOut?: bigint; reserve?: PublicKey } = {}
  ) {
    const share = shareAsset(vaultKey);
    return program.methods
      .deposit(bn(amount), bn(options.minSharesOut ?? 0n))
      .accountsPartial({
        user: user.publicKey,
        vault: vaultKey,
        assetMint: asset.mint,
        reserve:
          options.reserve ??
          reservePda(program.programId, vaultKey, asset.mint),
        userAsset: ataOf(asset, user.publicKey),
        shareMint: share.mint,
        userShare: ataOf(share, user.publicKey),
        assetTokenProgram: asset.programId,
        shareTokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([user])
      .rpc();
  }

  function redeemBuilder(
    user: Keypair,
    vaultKey: PublicKey,
    amount: bigint,
    remaining: AccountMeta[],
    options: {
      minAmountsOut?: bigint[];
      userShare?: PublicKey;
      shareMint?: PublicKey;
    } = {}
  ) {
    const share = shareAsset(vaultKey);
    return program.methods
      .redeem(bn(amount), (options.minAmountsOut ?? []).map(bn))
      .accountsPartial({
        user: user.publicKey,
        vault: vaultKey,
        shareMint: options.shareMint ?? share.mint,
        userShare: options.userShare ?? ataOf(share, user.publicKey),
        tokenProgram: TOKEN_PROGRAM_ID,
        token2022Program: TOKEN_2022_PROGRAM_ID,
      })
      .remainingAccounts(remaining)
      .signers([user]);
  }

  async function redeem(
    user: Keypair,
    vaultKey: PublicKey,
    amount: bigint,
    options: {
      minAmountsOut?: bigint[];
      remaining?: AccountMeta[];
      userShare?: PublicKey;
      shareMint?: PublicKey;
    } = {}
  ) {
    const state = await program.account.vault.fetch(vaultKey);
    const remaining =
      options.remaining ??
      (await redeemAccounts(connection, state, user.publicKey));
    return redeemBuilder(user, vaultKey, amount, remaining, options).rpc();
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
    ].join("\n");
    assert.include(text, code);
  }

  async function expectFailure(action: Promise<unknown>): Promise<void> {
    let failed = false;
    try {
      await action;
    } catch {
      failed = true;
    }
    assert.isTrue(failed, "expected the transaction to fail, but it succeeded");
  }

  /** 끝수 처리 없는 NAV. 분모는 10^20으로 공통이라 분자만 견준다. */
  function exactNav(state: VaultAccount): bigint {
    return state.assets.reduce(
      (sum, slot) =>
        sum +
        big(slot.balance) * big(slot.price) * 10n ** BigInt(18 - slot.decimals),
      0n
    );
  }

  /** 지분 1개의 가치가 `before`보다 `after`에서 낮지 않은지. 가격이 같을 때만 뜻이 있다. */
  function assertSharePriceNotLower(
    before: VaultAccount,
    after: VaultAccount
  ): void {
    const sharesBefore = big(before.totalShares);
    const sharesAfter = big(after.totalShares);
    if (sharesBefore === 0n) {
      return;
    }
    assert.isTrue(
      exactNav(after) * sharesBefore >= exactNav(before) * sharesAfter,
      "NAV per share went down"
    );
  }

  /** 장부 수량이 보관 계정의 실제 잔액을 넘지 않는지. */
  async function assertReservesCoverBooks(vaultKey: PublicKey): Promise<void> {
    const state = await program.account.vault.fetch(vaultKey);
    const mintInfos = await connection.getMultipleAccountsInfo(
      state.assets.map((slot) => slot.mint)
    );
    for (const [index, slot] of state.assets.entries()) {
      const actual = await balanceOf(slot.reserve, mintInfos[index]!.owner);
      assert.isTrue(actual >= big(slot.balance), `reserve ${index} is short`);
    }
  }

  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  before(async () => {
    await fund(alice, bob, mallory);
    usdc = await newAsset(6);
    bplr = await newAsset(9, TOKEN_2022_PROGRAM_ID);
    await give(usdc, alice.publicKey, 1_000_000_000n); // 1,000 USDC
    await give(bplr, bob.publicKey, 100_000_000_000n); // 100 BPLR
    await openAta(usdc, bob.publicKey);
    await openAta(bplr, alice.publicKey);
    await openAta(usdc, mallory.publicKey);
    await openAta(bplr, mallory.publicKey);
  });

  // ------------------------------------------------------------ initialize

  describe("initialize_vault", () => {
    it("rejects a zero price validity window", async () => {
      await expectError(
        program.methods
          .initializeVault(0)
          .accountsPartial({ admin: admin.publicKey })
          .rpc(),
        "InvalidPriceAge"
      );
    });

    it("creates the vault and a share mint that only the vault can mint", async () => {
      await program.methods
        .initializeVault(3600)
        .accountsPartial({ admin: admin.publicKey })
        .rpc();

      const state = await program.account.vault.fetch(vault);
      assert.isTrue(state.admin.equals(admin.publicKey));
      assert.isTrue(state.shareMint.equals(shareMint));
      assert.equal(big(state.totalShares), 0n);
      assert.equal(state.maxPriceAgeSecs, 3600);
      assert.lengthOf(state.assets, 0);

      const mint = await getMint(connection, shareMint);
      assert.equal(mint.decimals, 6);
      assert.equal(mint.supply, 0n);
      assert.isTrue(mint.mintAuthority!.equals(vault));
      assert.isNull(mint.freezeAuthority);

      for (const owner of [alice, bob, mallory]) {
        await openAta(shares, owner.publicKey);
      }
    });

    it("cannot be initialized twice by the same admin", async () => {
      await expectFailure(
        program.methods
          .initializeVault(60)
          .accountsPartial({ admin: admin.publicKey })
          .rpc()
      );
    });
  });

  // -------------------------------------------------------------- register

  describe("register_asset", () => {
    it("rejects a signer who is not the admin", async () => {
      await expectError(
        registerAsset(mallory, vault, usdc, { price: USD }),
        "Unauthorized"
      );
    });

    it("rejects a zero price and an out-of-range weight cap", async () => {
      await expectError(
        registerAsset(admin, vault, usdc, { price: 0n }),
        "ZeroPrice"
      );
      await expectError(
        registerAsset(admin, vault, usdc, { price: USD, maxWeightBps: 0 }),
        "InvalidWeightCap"
      );
      await expectError(
        registerAsset(admin, vault, usdc, { price: USD, maxWeightBps: 10_001 }),
        "InvalidWeightCap"
      );
    });

    it("rejects the share mint as an asset", async () => {
      await expectError(
        registerAsset(admin, vault, shares, { price: USD }),
        "ShareMintAsAsset"
      );
    });

    it("registers mock USDC (SPL Token) and mock BPLR (Token-2022, RWA slot)", async () => {
      await registerAsset(admin, vault, usdc, {
        price: USD,
        depositCap: 1_000_000_000_000n, // 1,000,000 USDC
      });
      await registerAsset(admin, vault, bplr, {
        price: 10n * USD,
        depositCap: 50_000_000_000_000n, // 50,000 BPLR
        maxWeightBps: 4_000,
        isRwa: true,
      });

      const state = await program.account.vault.fetch(vault);
      assert.lengthOf(state.assets, 2);
      const [first, second] = state.assets;
      assert.isTrue(first.mint.equals(usdc.mint));
      assert.equal(first.decimals, 6);
      assert.equal(big(first.price), USD);
      assert.isFalse(first.isRwa);
      assert.isTrue(first.depositsEnabled);
      assert.isTrue(second.mint.equals(bplr.mint));
      assert.equal(second.decimals, 9);
      assert.equal(second.maxWeightBps, 4_000);
      assert.isTrue(second.isRwa);

      const reserve = await getAccount(
        connection,
        second.reserve,
        undefined,
        bplr.programId
      );
      assert.isTrue(reserve.owner.equals(vault));
      assert.isTrue(reserve.mint.equals(bplr.mint));
    });

    it("rejects registering the same asset twice", async () => {
      await expectFailure(registerAsset(admin, vault, usdc, { price: USD }));
    });
  });

  // ------------------------------------------------------- admin settings

  describe("set_price and set_asset_config", () => {
    it("reject a signer who is not the admin", async () => {
      await expectError(
        program.methods
          .setPrice(usdc.mint, bn(2n * USD))
          .accountsPartial({ admin: mallory.publicKey, vault })
          .signers([mallory])
          .rpc(),
        "Unauthorized"
      );
      await expectError(
        program.methods
          .setAssetConfig(usdc.mint, bn(1n), FULL_WEIGHT, false)
          .accountsPartial({ admin: mallory.publicKey, vault })
          .signers([mallory])
          .rpc(),
        "Unauthorized"
      );
      const state = await program.account.vault.fetch(vault);
      assert.equal(big(state.assets[0].price), USD);
      assert.isTrue(state.assets[0].depositsEnabled);
    });

    it("reject a zero price, an unknown asset and an out-of-range weight cap", async () => {
      await expectError(
        program.methods
          .setPrice(usdc.mint, bn(0n))
          .accountsPartial({ admin: admin.publicKey, vault })
          .rpc(),
        "ZeroPrice"
      );
      await expectError(
        program.methods
          .setPrice(Keypair.generate().publicKey, bn(USD))
          .accountsPartial({ admin: admin.publicKey, vault })
          .rpc(),
        "AssetNotRegistered"
      );
      await expectError(
        program.methods
          .setAssetConfig(usdc.mint, bn(1n), 0, true)
          .accountsPartial({ admin: admin.publicKey, vault })
          .rpc(),
        "InvalidWeightCap"
      );
    });
  });

  // --------------------------------------------------------------- deposit

  describe("deposit", () => {
    it("rejects a first deposit worth no more than the dead shares", async () => {
      // 0.001 USDC = 가치 1,000 = DEAD_SHARES
      await expectError(
        deposit(alice, vault, usdc, 1_000n),
        "FirstDepositTooSmall"
      );
    });

    it("does not let a weight-capped RWA asset seed an empty vault", async () => {
      await expectError(
        deposit(bob, vault, bplr, 1_000_000_000n),
        "WeightCapExceeded"
      );
    });

    it("mints 1 STAPLE per USD on the first deposit and locks the dead shares", async () => {
      await deposit(alice, vault, usdc, 100_000_000n); // 100 USDC

      const state = await program.account.vault.fetch(vault);
      assert.equal(big(state.totalShares), 100_000_000n);
      assert.equal(big(state.assets[0].balance), 100_000_000n);
      assert.equal(
        await balanceOf(ataOf(shares, alice.publicKey)),
        100_000_000n - DEAD_SHARES
      );
      assert.equal(
        (await getMint(connection, shareMint)).supply,
        100_000_000n - DEAD_SHARES
      );
      assert.equal(navOf(state), 100_000_000n);
    });

    it("rejects a zero amount and a share minimum that is not met", async () => {
      await expectError(deposit(alice, vault, usdc, 0n), "ZeroAmount");
      await expectError(
        deposit(alice, vault, usdc, 1_000_000n, { minSharesOut: 1_000_001n }),
        "SlippageExceeded"
      );
    });

    it("rounding boundary: 99 units of BPLR mint nothing, 100 units mint exactly one share unit", async () => {
      // 9자리 BPLR 99단위 × 10 USD = 0.99 × 10^-6 USD → 가치 0
      await expectError(deposit(bob, vault, bplr, 99n), "ZeroShares");

      const before = await program.account.vault.fetch(vault);
      await deposit(bob, vault, bplr, 100n);
      const after = await program.account.vault.fetch(vault);

      assert.equal(await balanceOf(ataOf(shares, bob.publicKey)), 1n);
      assert.equal(big(after.totalShares), big(before.totalShares) + 1n);
      assertSharePriceNotLower(before, after);
    });

    it("mints shares for an RWA deposit inside its weight cap", async () => {
      const before = await program.account.vault.fetch(vault);
      const amount = 5_000_000_000n; // 5 BPLR = 50 USD
      const value = assetValue(amount, 10n * USD, 9);
      const expected = expectedShares(before, value);
      assert.equal(expected, 50_000_000n);

      const sharesBefore = await balanceOf(ataOf(shares, bob.publicKey));
      await deposit(bob, vault, bplr, amount, { minSharesOut: expected });
      const after = await program.account.vault.fetch(vault);

      assert.equal(
        await balanceOf(ataOf(shares, bob.publicKey)),
        sharesBefore + expected
      );
      assert.equal(big(after.assets[1].balance), 5_000_000_100n);
      assertSharePriceNotLower(before, after);
    });

    it("rejects an RWA deposit that would push its weight over the cap", async () => {
      // BPLR 80 USD / NAV 180 USD = 44% > 40%
      await expectError(
        deposit(bob, vault, bplr, 3_000_000_000n),
        "WeightCapExceeded"
      );
    });

    it("rejects a deposit over the asset deposit cap", async () => {
      const setCap = (cap: bigint) =>
        program.methods
          .setAssetConfig(usdc.mint, bn(cap), FULL_WEIGHT, true)
          .accountsPartial({ admin: admin.publicKey, vault })
          .rpc();

      await setCap(100_000_000n); // 지금 수량과 같은 한도
      await expectError(deposit(alice, vault, usdc, 1n), "DepositCapExceeded");
      await setCap(1_000_000_000_000n);
    });

    it("rejects deposits while the asset is disabled", async () => {
      const setEnabled = (enabled: boolean) =>
        program.methods
          .setAssetConfig(
            usdc.mint,
            bn(1_000_000_000_000n),
            FULL_WEIGHT,
            enabled
          )
          .accountsPartial({ admin: admin.publicKey, vault })
          .rpc();

      await setEnabled(false);
      await expectError(
        deposit(alice, vault, usdc, 1_000_000n),
        "DepositsDisabled"
      );
      await setEnabled(true);
    });

    it("rejects a token account that is not the registered reserve", async () => {
      await expectError(
        deposit(alice, vault, usdc, 1_000_000n, {
          reserve: ataOf(usdc, mallory.publicKey),
        }),
        "SlotAccountMismatch"
      );
    });

    it("rejects an asset that is not registered", async () => {
      const stray = await newAsset(6);
      await give(stray, alice.publicKey, 1_000_000n);
      const fakeReserve = await openAta(stray, mallory.publicKey);
      await expectError(
        deposit(alice, vault, stray, 1_000_000n, { reserve: fakeReserve }),
        "AssetNotRegistered"
      );
    });
  });

  // ------------------------------------------------------------------- nav

  describe("nav", () => {
    it("returns the sum of booked balances at stored prices", async () => {
      const state = await program.account.vault.fetch(vault);
      const view = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();

      assert.equal(big(view.navUsd), 150_000_001n);
      assert.equal(big(view.navUsd), navOf(state));
      assert.equal(big(view.totalShares), 150_000_001n);
      assert.equal(big(view.sharePriceUsd), 1_000_000n);
      assert.isFalse(view.stale);
    });

    it("moves when the admin updates the RWA price, and the share price follows", async () => {
      await program.methods
        .setPrice(bplr.mint, bn(1_025_000_000n)) // 10.25 USD
        .accountsPartial({ admin: admin.publicKey, vault })
        .rpc();

      const view = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      // 100 USDC + 5.0000001 BPLR × 10.25 = 151.250001025 → 내림
      assert.equal(big(view.navUsd), 151_250_001n);
      assert.equal(
        big(view.sharePriceUsd),
        (151_250_001n * 1_000_000n) / 150_000_001n
      );
      assert.equal(big(view.sharePriceUsd), 1_008_333n);
    });

    it("prices a later deposit at the NAV rounded up and rounds the shares down", async () => {
      const before = await program.account.vault.fetch(vault);
      const amount = 151_250_001n; // 151.250001 USDC, 내림한 NAV와 같은 가치
      const value = assetValue(amount, USD, 6);
      const expected = expectedShares(before, value);
      // 분모는 올림한 NAV 151,250,002라서 150,000,000.008… → 150,000,000.
      // 내림한 NAV 151,250,001로 나눴다면 150,000,001이 나온다.
      assert.equal(expected, 150_000_000n);
      assert.equal(
        (value * big(before.totalShares)) / navOf(before),
        150_000_001n
      );

      const sharesBefore = await balanceOf(ataOf(shares, alice.publicKey));
      await deposit(alice, vault, usdc, amount);
      const after = await program.account.vault.fetch(vault);

      assert.equal(
        await balanceOf(ataOf(shares, alice.publicKey)),
        sharesBefore + expected
      );
      assertSharePriceNotLower(before, after);
    });

    it("ignores tokens sent straight to a reserve account", async () => {
      const before = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      const reserve = reservePda(program.programId, vault, usdc.mint);

      await transferChecked(
        connection,
        admin,
        ataOf(usdc, alice.publicKey),
        usdc.mint,
        reserve,
        alice,
        5_000_000n,
        6
      );

      const after = await program.methods
        .nav()
        .accountsPartial({ vault })
        .view();
      const state = await program.account.vault.fetch(vault);
      assert.equal(big(after.navUsd), big(before.navUsd));
      assert.equal(
        await balanceOf(reserve),
        big(state.assets[0].balance) + 5_000_000n
      );
    });
  });

  // ---------------------------------------------------------------- redeem

  describe("redeem", () => {
    it("rejects zero shares and malformed remaining accounts", async () => {
      const state = await program.account.vault.fetch(vault);
      const accounts = await redeemAccounts(connection, state, alice.publicKey);

      await expectError(redeem(alice, vault, 0n), "ZeroAmount");
      await expectError(
        redeem(alice, vault, 1_000_000n, { remaining: accounts.slice(0, 3) }),
        "InvalidRemainingAccounts"
      );
      // 슬롯 순서를 바꿔서 넣는다
      await expectError(
        redeem(alice, vault, 1_000_000n, {
          remaining: [...accounts.slice(3, 6), ...accounts.slice(0, 3)],
        }),
        "SlotAccountMismatch"
      );
    });

    it("rejects a token account passed in place of a reserve", async () => {
      const state = await program.account.vault.fetch(vault);
      const accounts = await redeemAccounts(connection, state, alice.publicKey);
      accounts[1] = {
        pubkey: ataOf(usdc, mallory.publicKey),
        isSigner: false,
        isWritable: true,
      };
      await expectError(
        redeem(alice, vault, 1_000_000n, { remaining: accounts }),
        "SlotAccountMismatch"
      );
    });

    it("rejects minimum amounts with the wrong length or above the payout", async () => {
      const state = await program.account.vault.fetch(vault);
      const payout = expectedRedeem(state, 1_000_000n);

      await expectError(
        redeem(alice, vault, 1_000_000n, { minAmountsOut: [0n] }),
        "InvalidMinAmounts"
      );
      await expectError(
        redeem(alice, vault, 1_000_000n, {
          minAmountsOut: [payout[0] + 1n, payout[1]],
        }),
        "SlippageExceeded"
      );
    });

    it("pays every asset pro rata, rounds each payout down and never touches prices", async () => {
      const before = await program.account.vault.fetch(vault);
      const amount = 33_333_333n;
      const payout = expectedRedeem(before, amount);
      const usdcBefore = await balanceOf(ataOf(usdc, alice.publicKey));
      const bplrBefore = await balanceOf(
        ataOf(bplr, alice.publicKey),
        bplr.programId
      );
      const sharesBefore = await balanceOf(ataOf(shares, alice.publicKey));

      await redeem(alice, vault, amount, { minAmountsOut: payout });
      const after = await program.account.vault.fetch(vault);

      assert.equal(
        await balanceOf(ataOf(usdc, alice.publicKey)),
        usdcBefore + payout[0]
      );
      assert.equal(
        await balanceOf(ataOf(bplr, alice.publicKey), bplr.programId),
        bplrBefore + payout[1]
      );
      assert.equal(
        await balanceOf(ataOf(shares, alice.publicKey)),
        sharesBefore - amount
      );
      assert.equal(big(after.totalShares), big(before.totalShares) - amount);

      for (const [index, slot] of after.assets.entries()) {
        const balanceBefore = big(before.assets[index].balance);
        const balanceAfter = big(slot.balance);
        assert.equal(balanceAfter, balanceBefore - payout[index]);
        // 내림 확인: 받은 수량 × 지분 총량 <= 수량 × 태운 지분 < (받은 수량 + 1) × 지분 총량
        const exact = balanceBefore * amount;
        assert.isTrue(payout[index] * big(before.totalShares) <= exact);
        assert.isTrue((payout[index] + 1n) * big(before.totalShares) > exact);
        // 남은 지분 1개당 수량이 줄지 않는다
        assert.isTrue(
          balanceAfter * big(before.totalShares) >=
            balanceBefore * big(after.totalShares)
        );
        assert.equal(big(slot.price), big(before.assets[index].price));
      }
      assertSharePriceNotLower(before, after);
    });

    it("does not let someone else burn a holder's shares", async () => {
      const before = await program.account.vault.fetch(vault);
      const sharesBefore = await balanceOf(ataOf(shares, alice.publicKey));

      await expectFailure(
        redeem(mallory, vault, 1_000_000n, {
          userShare: ataOf(shares, alice.publicKey),
        })
      );

      const after = await program.account.vault.fetch(vault);
      assert.equal(
        await balanceOf(ataOf(shares, alice.publicKey)),
        sharesBefore
      );
      assert.equal(big(after.totalShares), big(before.totalShares));
    });

    it("rejects a share mint that is not the vault's, so fake shares cannot drain the vault", async () => {
      // 금고의 share_mint가 아닌 mint를 넘기면 그 mint의 토큰을 태우고 진짜 자산을 받아 갈 수 있다.
      // Redeem의 `has_one = share_mint`가 막는다.
      const fake = await newAsset(6);
      await give(fake, mallory.publicKey, 10n ** 15n);
      const before = await program.account.vault.fetch(vault);
      const usdcBefore = await balanceOf(ataOf(usdc, mallory.publicKey));
      const bplrBefore = await balanceOf(
        ataOf(bplr, mallory.publicKey),
        bplr.programId
      );

      await expectError(
        redeem(mallory, vault, big(before.totalShares) - DEAD_SHARES, {
          shareMint: fake.mint,
          userShare: ataOf(fake, mallory.publicKey),
        }),
        "ConstraintHasOne"
      );

      const after = await program.account.vault.fetch(vault);
      assert.equal(await balanceOf(ataOf(usdc, mallory.publicKey)), usdcBefore);
      assert.equal(
        await balanceOf(ataOf(bplr, mallory.publicKey), bplr.programId),
        bplrBefore
      );
      assert.equal(big(after.totalShares), big(before.totalShares));
      assert.deepEqual(
        after.assets.map((slot) => big(slot.balance)),
        before.assets.map((slot) => big(slot.balance))
      );
    });

    it("rejects redeeming more shares than the holder owns", async () => {
      const owned = await balanceOf(ataOf(shares, bob.publicKey));
      await expectFailure(redeem(bob, vault, owned + 1n));
    });

    it("still redeems while deposits are disabled", async () => {
      const setEnabled = (
        mint: PublicKey,
        cap: bigint,
        weight: number,
        enabled: boolean
      ) =>
        program.methods
          .setAssetConfig(mint, bn(cap), weight, enabled)
          .accountsPartial({ admin: admin.publicKey, vault })
          .rpc();

      await setEnabled(usdc.mint, 1_000_000_000_000n, FULL_WEIGHT, false);
      await setEnabled(bplr.mint, 50_000_000_000_000n, 4_000, false);
      await redeem(bob, vault, 1_000_000n);
      await setEnabled(usdc.mint, 1_000_000_000_000n, FULL_WEIGHT, true);
      await setEnabled(bplr.mint, 50_000_000_000_000n, 4_000, true);
    });

    it("leaves the dead shares and their backing behind when every holder exits", async () => {
      for (const holder of [alice, bob]) {
        const owned = await balanceOf(ataOf(shares, holder.publicKey));
        const before = await program.account.vault.fetch(vault);
        await redeem(holder, vault, owned);
        assertSharePriceNotLower(
          before,
          await program.account.vault.fetch(vault)
        );
      }

      const state = await program.account.vault.fetch(vault);
      assert.equal(big(state.totalShares), DEAD_SHARES);
      assert.equal((await getMint(connection, shareMint)).supply, 0n);
      for (const slot of state.assets) {
        assert.isTrue(big(slot.balance) > 0n);
      }
      await assertReservesCoverBooks(vault);
    });
  });

  // ------------------------------------------- eight slots and Token-2022

  describe("a vault with every slot filled", () => {
    const admin2 = Keypair.generate();
    const dave = Keypair.generate();
    const vault2 = vaultPda(program.programId, admin2.publicKey);
    const share2 = shareAsset(vault2);
    let coarse: Asset; // 자릿수 0, 1개 1,000 USD
    let fee: Asset; // 전송 수수료 1%
    let plain: Asset[];

    before(async () => {
      await fund(admin2, dave);
      await program.methods
        .initializeVault(3600)
        .accountsPartial({ admin: admin2.publicKey })
        .signers([admin2])
        .rpc();
      await openAta(share2, dave.publicKey);

      coarse = await newAsset(0);
      fee = await newFeeAsset(6, 100);
      plain = [];
      for (let index = 0; index < 6; index += 1) {
        plain.push(await newAsset(6));
      }
      await give(coarse, dave.publicKey, 10n);
      await give(fee, dave.publicKey, 1_000_000_000n);
      for (const asset of plain) {
        await give(asset, dave.publicKey, 1_000_000_000n);
      }
    });

    it("registers eight assets and rejects a ninth", async () => {
      await registerAsset(admin2, vault2, coarse, { price: 1_000n * USD });
      await registerAsset(admin2, vault2, fee, { price: USD });
      for (const asset of plain) {
        await registerAsset(admin2, vault2, asset, { price: USD });
      }
      const state = await program.account.vault.fetch(vault2);
      assert.lengthOf(state.assets, 8);

      const ninth = await newAsset(6);
      await expectError(
        registerAsset(admin2, vault2, ninth, { price: USD }),
        "TooManyAssets"
      );
    });

    /** 지분 주인이 수수료도 내는(서명 1개) 상환. */
    async function redeemAsSoleSigner(
      amount: bigint,
      minAmountsOut: bigint[] = []
    ) {
      const state = await program.account.vault.fetch(vault2);
      const remaining = await redeemAccounts(connection, state, dave.publicKey);
      const transaction = await redeemBuilder(dave, vault2, amount, remaining, {
        minAmountsOut,
      }).transaction();
      transaction.feePayer = dave.publicKey;
      return sendAndConfirmTransaction(connection, transaction, [dave]);
    }

    it("rejects a redeem that would burn shares for nothing", async () => {
      await deposit(dave, vault2, coarse, 5n); // 5개 = 5,000 USD
      const state = await program.account.vault.fetch(vault2);
      assert.equal(big(state.totalShares), 5_000_000_000n);
      // 지분 1단위의 몫은 5 × 1 ÷ 5,000,000,000 → 0
      await expectError(redeemAsSoleSigner(1n), "NothingToRedeem");
    });

    it("does not fit a legacy transaction when a separate fee payer signs too", async () => {
      // 서명 2개 + 계정 32개 = 1243바이트 > 1232. 이 경우에는 주소 조회 테이블이 필요하다.
      await expectError(redeem(dave, vault2, 1n), "Transaction too large");
    });

    it("books only what a transfer-fee asset actually delivers", async () => {
      const before = await program.account.vault.fetch(vault2);
      const sent = 100_000_000n;
      const received = 99_000_000n; // 수수료 1%를 뺀 수량
      const expected = expectedShares(before, assetValue(received, USD, 6));
      const sharesBefore = await balanceOf(ataOf(share2, dave.publicKey));

      await deposit(dave, vault2, fee, sent);
      const after = await program.account.vault.fetch(vault2);

      assert.equal(big(after.assets[1].balance), received);
      assert.equal(
        await balanceOf(ataOf(share2, dave.publicKey)),
        sharesBefore + expected
      );
      assertSharePriceNotLower(before, after);
      await assertReservesCoverBooks(vault2);
    });

    it("redeems all eight slots in one transaction signed by the holder alone", async () => {
      for (const asset of plain) {
        await deposit(dave, vault2, asset, 50_000_000n);
      }
      const before = await program.account.vault.fetch(vault2);
      const owned = await balanceOf(ataOf(share2, dave.publicKey));
      const amount = owned / 2n;
      const payout = expectedRedeem(before, amount);
      const coarseBefore = await balanceOf(ataOf(coarse, dave.publicKey));

      await redeemAsSoleSigner(amount, payout);

      const after = await program.account.vault.fetch(vault2);
      for (const [index, slot] of after.assets.entries()) {
        assert.equal(
          big(slot.balance),
          big(before.assets[index].balance) - payout[index]
        );
      }
      // 자릿수 0 자산: 5 × 절반 미만 지분 → 2개만 나온다
      assert.equal(payout[0], 2n);
      assert.equal(
        await balanceOf(ataOf(coarse, dave.publicKey)),
        coarseBefore + 2n
      );
      assertSharePriceNotLower(before, after);
      await assertReservesCoverBooks(vault2);
    });
  });

  // --------------------------------------------------------- stale prices

  describe("price validity window", () => {
    const admin3 = Keypair.generate();
    const erin = Keypair.generate();
    const vault3 = vaultPda(program.programId, admin3.publicKey);
    const share3 = shareAsset(vault3);
    const MAX_AGE_SECS = 4;
    let asset: Asset;

    const refreshPrice = () =>
      program.methods
        .setPrice(asset.mint, bn(USD))
        .accountsPartial({ admin: admin3.publicKey, vault: vault3 })
        .signers([admin3])
        .rpc();

    before(async () => {
      await fund(admin3, erin);
      asset = await newAsset(6);
      await give(asset, erin.publicKey, 1_000_000_000n);
      await program.methods
        .initializeVault(MAX_AGE_SECS)
        .accountsPartial({ admin: admin3.publicKey })
        .signers([admin3])
        .rpc();
      await openAta(share3, erin.publicKey);
      await registerAsset(admin3, vault3, asset, { price: USD });
    });

    it("accepts a deposit while the price is fresh", async () => {
      await refreshPrice();
      await deposit(erin, vault3, asset, 10_000_000n);
      const view = await program.methods
        .nav()
        .accountsPartial({ vault: vault3 })
        .view();
      assert.isFalse(view.stale);
      assert.equal(big(view.navUsd), 10_000_000n);
    });

    it("rejects deposits once the price is older than the window, and reports it in nav", async () => {
      await sleep((MAX_AGE_SECS + 3) * 1000);
      const view = await program.methods
        .nav()
        .accountsPartial({ vault: vault3 })
        .view();
      assert.isTrue(view.stale);
      assert.equal(big(view.navUsd), 10_000_000n);
      await expectError(deposit(erin, vault3, asset, 1_000_000n), "StalePrice");
    });

    it("still redeems while the price is stale", async () => {
      const before = await balanceOf(ataOf(asset, erin.publicKey));
      await redeem(erin, vault3, 2_000_000n);
      assert.equal(
        await balanceOf(ataOf(asset, erin.publicKey)),
        before + 2_000_000n
      );
    });

    it("accepts deposits again after the admin refreshes the price", async () => {
      await refreshPrice();
      await deposit(erin, vault3, asset, 1_000_000n);
      const view = await program.methods
        .nav()
        .accountsPartial({ vault: vault3 })
        .view();
      assert.isFalse(view.stale);
    });

    it("rejects a deposit into a fresh slot while another slot's price is stale", async () => {
      // 예치하는 자산의 가격만 새것이어도, NAV에 들어가는 다른 자산의 가격이 오래됐으면 거절한다.
      const admin5 = Keypair.generate();
      const user = Keypair.generate();
      const vault5 = vaultPda(program.programId, admin5.publicKey);
      await fund(admin5, user);
      const held = await newAsset(6);
      const fresh = await newAsset(6);
      await give(held, user.publicKey, 1_000_000_000n);
      await give(fresh, user.publicKey, 1_000_000_000n);
      await program.methods
        .initializeVault(MAX_AGE_SECS)
        .accountsPartial({ admin: admin5.publicKey })
        .signers([admin5])
        .rpc();
      await openAta(shareAsset(vault5), user.publicKey);
      await registerAsset(admin5, vault5, held, { price: USD });
      await registerAsset(admin5, vault5, fresh, { price: USD });
      await deposit(user, vault5, held, 10_000_000n);

      await sleep((MAX_AGE_SECS + 3) * 1000);
      const setPrice = (asset: Asset) =>
        program.methods
          .setPrice(asset.mint, bn(USD))
          .accountsPartial({ admin: admin5.publicKey, vault: vault5 })
          .signers([admin5])
          .rpc();
      await setPrice(fresh);
      await expectError(
        deposit(user, vault5, fresh, 10_000_000n),
        "StalePrice"
      );

      // 오래된 쪽 가격을 갱신하면 같은 예치가 된다
      await setPrice(held);
      await deposit(user, vault5, fresh, 10_000_000n);
    });
  });

  // ---------------------------------------------------------------- faucet

  describe("faucet for demo tokens", () => {
    const admin4 = Keypair.generate();
    const frank = Keypair.generate();
    const grace = Keypair.generate();
    const vault4 = vaultPda(program.programId, admin4.publicKey);
    let toy: Asset; // 발행 권한 = faucet PDA, SPL Token
    let toy22: Asset; // 발행 권한 = faucet PDA, Token-2022
    let issued: Asset; // 발행 권한 = 발행자 키 (실제 자산과 같은 모양)
    let unlisted: Asset; // 발행 권한 = faucet PDA, 금고에 등록하지 않음

    const faucetOf = (asset: Asset) =>
      faucetPda(program.programId, vault4, asset.mint);
    const claimOf = (asset: Asset, user: PublicKey) =>
      faucetClaimPda(program.programId, faucetOf(asset), user);

    async function newFaucetAsset(
      decimals: number,
      programId = TOKEN_PROGRAM_ID
    ): Promise<Asset> {
      const mint = Keypair.generate();
      await createMint(
        connection,
        admin,
        faucetPda(program.programId, vault4, mint.publicKey),
        null,
        decimals,
        mint,
        undefined,
        programId
      );
      return { mint: mint.publicKey, programId, decimals };
    }

    function openFaucet(signer: Keypair, asset: Asset, amount: bigint) {
      return program.methods
        .openFaucet(bn(amount))
        .accountsPartial({
          admin: signer.publicKey,
          vault: vault4,
          assetMint: asset.mint,
          faucet: faucetOf(asset),
          tokenProgram: asset.programId,
        })
        .signers([signer])
        .rpc();
    }

    async function claim(user: Keypair, asset: Asset) {
      await openAta(asset, user.publicKey);
      return program.methods
        .claimFaucet()
        .accountsPartial({
          user: user.publicKey,
          faucet: faucetOf(asset),
          mint: asset.mint,
          claim: claimOf(asset, user.publicKey),
          userToken: ataOf(asset, user.publicKey),
          tokenProgram: asset.programId,
        })
        .signers([user])
        .rpc();
    }

    before(async () => {
      await fund(admin4, frank, grace);
      await program.methods
        .initializeVault(3600)
        .accountsPartial({ admin: admin4.publicKey })
        .signers([admin4])
        .rpc();
      toy = await newFaucetAsset(6);
      toy22 = await newFaucetAsset(9, TOKEN_2022_PROGRAM_ID);
      issued = await newAsset(6);
      unlisted = await newFaucetAsset(6);
      for (const asset of [toy, toy22, issued]) {
        await registerAsset(admin4, vault4, asset, { price: USD });
      }
    });

    it("rejects a signer who is not the admin", async () => {
      await expectError(openFaucet(mallory, toy, 1_000_000n), "Unauthorized");
    });

    it("rejects a zero amount and an asset the vault does not hold", async () => {
      await expectError(openFaucet(admin4, toy, 0n), "ZeroAmount");
      await expectError(
        openFaucet(admin4, unlisted, 1_000_000n),
        "AssetNotRegistered"
      );
    });

    it("refuses an asset whose mint authority is not the faucet", async () => {
      await expectError(
        openFaucet(admin4, issued, 1_000_000n),
        "FaucetNotMintAuthority"
      );
    });

    it("pays a fixed amount once per wallet and leaves the vault books alone", async () => {
      await openFaucet(admin4, toy, 1_000_000_000n);
      const before = await program.account.vault.fetch(vault4);

      await claim(frank, toy);
      assert.equal(
        await balanceOf(ataOf(toy, frank.publicKey)),
        1_000_000_000n
      );
      await expectFailure(claim(frank, toy));
      assert.equal(
        await balanceOf(ataOf(toy, frank.publicKey)),
        1_000_000_000n
      );
      await claim(grace, toy);
      assert.equal(
        await balanceOf(ataOf(toy, grace.publicKey)),
        1_000_000_000n
      );

      const record = await program.account.faucetClaim.fetch(
        claimOf(toy, frank.publicKey)
      );
      assert.isAbove(record.claimedAt.toNumber(), 0);
      const after = await program.account.vault.fetch(vault4);
      assert.equal(big(after.totalShares), big(before.totalShares));
      assert.deepEqual(
        after.assets.map((slot) => big(slot.balance)),
        before.assets.map((slot) => big(slot.balance))
      );
    });

    it("works for a Token-2022 asset and opens only once per asset", async () => {
      await openFaucet(admin4, toy22, 100_000_000_000n);
      await claim(frank, toy22);
      assert.equal(
        await balanceOf(ataOf(toy22, frank.publicKey), TOKEN_2022_PROGRAM_ID),
        100_000_000_000n
      );
      await expectFailure(openFaucet(admin4, toy22, 1n));
    });
  });
});

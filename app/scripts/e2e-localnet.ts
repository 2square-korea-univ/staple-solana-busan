// 웹 앱이 쓰는 클라이언트 코드(src/lib)를 로컬 validator에 그대로 돌려 본다.
// 화면의 버튼이 부르는 함수와 같은 함수다. 수치는 scripts/demo.ts의 시연과 같아야 한다.
//
//   bash app/scripts/localnet.sh            # validator와 프로그램 준비
//   cd app && yarn e2e                      # 이 파일
//
// 환경변수: STPL_RPC_URL (기본 http://127.0.0.1:8899)

import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { explainError } from "../src/lib/errors";
import {
  DEMO_ASSETS,
  airdrop,
  createMockMint,
  deposit,
  fetchHoldings,
  fetchMintInfos,
  fetchVault,
  initializeVault,
  keypairWallet,
  makeProgram,
  mintMock,
  programDeployed,
  redeem,
  setPrice,
  simulateNav,
} from "../src/lib/vault";
import { SHARE_DECIMALS, expectedRedeem, expectedShares, assetValue, formatUnits, parseUnits } from "../src/lib/staple";

const RPC_URL = process.env.STPL_RPC_URL ?? "http://127.0.0.1:8899";
const connection = new Connection(RPC_URL, "confirmed");

let failures = 0;
function check(label: string, actual: string, expected: string) {
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}: ${actual}${ok ? "" : ` (기대 ${expected})`}`);
}

async function expectRejected(label: string, action: Promise<unknown>, code: string) {
  try {
    await action;
    failures += 1;
    console.log(`FAIL  ${label}: 통과했다 (기대 ${code})`);
  } catch (error) {
    const explained = explainError(error);
    check(label, `${explained.code ?? "없음"} / ${explained.title}`, `${code} / ${explained.title}`);
  }
}

async function main() {
  console.log(`RPC ${RPC_URL}`);
  const operator = Keypair.generate();
  const investorA = Keypair.generate();
  const investorB = Keypair.generate();
  const issuer = Keypair.generate();

  const asOperator = makeProgram(connection, keypairWallet(operator));
  const asA = makeProgram(connection, keypairWallet(investorA));
  const asB = makeProgram(connection, keypairWallet(investorB));
  check("프로그램 배포", String(await programDeployed(connection, asOperator.programId)), "true");

  for (const key of [operator, investorA, investorB, issuer]) await airdrop(connection, key.publicKey, 2);

  const mints: PublicKey[] = [];
  for (const asset of DEMO_ASSETS) mints.push(await createMockMint(connection, issuer, asset));
  const signature = await initializeVault(
    asOperator,
    3600,
    DEMO_ASSETS.map((asset, index) => ({ ...asset, mint: mints[index] })),
  );
  console.log(`      금고 생성 tx ${signature}`);

  let vault = (await fetchVault(asOperator, operator.publicKey))!;
  const infos = await fetchMintInfos(connection, vault.assets.map((slot) => slot.mint));
  check("등록 자산 수", String(vault.assets.length), "2");
  check("BPLR 온체인 기호", infos[1].symbol ?? "", "BPLR");
  check("발행 권한 = 발행 키", String(infos[0].mintAuthority?.equals(issuer.publicKey)), "true");

  await mintMock(connection, issuer, infos[0], investorA.publicKey, parseUnits("1000", 6));
  await mintMock(connection, issuer, infos[1], investorB.publicKey, parseUnits("100", 9));

  // 투자자 A: 1,000 mUSDC
  const valueA = assetValue(parseUnits("1000", 6), vault.assets[0].price, 6);
  const previewA = expectedShares(vault, valueA);
  await deposit(asA, vault, infos[0], parseUnits("1000", 6), previewA);
  let holdingsA = await fetchHoldings(connection, investorA.publicKey, infos, vault.shareMint);
  check("A 예치 후 STAPLE", formatUnits(holdingsA.staple, SHARE_DECIMALS), "999.999000");
  check("A 미리보기 = 실제", formatUnits(previewA, SHARE_DECIMALS), "999.999000");

  // 투자자 B: 60 BPLR
  vault = (await fetchVault(asOperator, operator.publicKey))!;
  await deposit(asB, vault, infos[1], parseUnits("60", 9), 0n);
  const holdingsB = await fetchHoldings(connection, investorB.publicKey, infos, vault.shareMint);
  check("B 예치 후 STAPLE", formatUnits(holdingsB.staple, SHARE_DECIMALS), "600.000000");
  vault = (await fetchVault(asOperator, operator.publicKey))!;
  check("NAV (nav 시뮬레이션)", formatUnits((await simulateNav(asOperator, vault)).navUsd, 6), "1600.000000");

  await expectRejected(
    "B가 BPLR 10개 추가 (비중 41.2%)",
    deposit(asB, vault, infos[1], parseUnits("10", 9), 0n),
    "WeightCapExceeded",
  );

  await setPrice(asOperator, vault, infos[1].mint, "10.25");
  vault = (await fetchVault(asOperator, operator.publicKey))!;
  const nav = await simulateNav(asOperator, vault);
  check("가격 갱신 뒤 NAV", formatUnits(nav.navUsd, 6), "1615.000000");
  check("STAPLE 1개 가격", formatUnits(nav.sharePriceUsd, 6), "1.009375");

  const usdcBefore = holdingsA.assets[0];
  const payout = expectedRedeem(vault, parseUnits("500", SHARE_DECIMALS));
  await redeem(asA, vault, infos, parseUnits("500", SHARE_DECIMALS), payout);
  holdingsA = await fetchHoldings(connection, investorA.publicKey, infos, vault.shareMint);
  check("A 상환 mUSDC", formatUnits(holdingsA.assets[0] - usdcBefore, 6), "312.500000");
  check("A 상환 BPLR", formatUnits(holdingsA.assets[1], 9), "18.750000000");
  vault = (await fetchVault(asOperator, operator.publicKey))!;
  check("상환 뒤 NAV", formatUnits((await simulateNav(asOperator, vault)).navUsd, 6), "1110.312500");

  await expectRejected("A가 가격 변경", setPrice(asA, vault, infos[1].mint, "100"), "Unauthorized");

  console.log(failures === 0 ? "\n모두 통과" : `\n실패 ${failures}개`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(explainError(error), error);
  process.exit(1);
});

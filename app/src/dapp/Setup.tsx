import { useState, type FormEvent, type ReactNode } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { DEFAULT_VAULT_ADMIN, IS_LOCAL } from "../lib/config";
import { priceUsd, parseUnits, vaultPda } from "../lib/staple";
import { DEMO_ASSETS, airdrop, createMockMint, initializeVault, type StapleProgram } from "../lib/vault";
import { DemoWalletName, issuerKeypair } from "./demoWallet";
import type { ActionResult, ActivityEntry } from "./hooks";
import { rememberLabel } from "./labels";
import { Outcome, Spinner } from "./ui";

type Run = (label: string, action: () => Promise<ActionResult>) => Promise<ActivityEntry>;

const AGE_CHOICES = [
  { secs: 3600, label: "1시간" },
  { secs: 86_400, label: "24시간" },
];

export function Setup({
  program,
  run,
  busy,
  onOpen,
  missingAdmin,
  baskets,
}: {
  program: StapleProgram;
  run: Run;
  busy: string | null;
  onOpen: (admin: PublicKey) => void;
  missingAdmin: PublicKey | null;
  /** 옆 칸 위에 두는 바스켓 데모 카드(로컬). */
  baskets?: ReactNode;
}) {
  const { connection } = useConnection();
  const { publicKey, select } = useWallet();
  const [age, setAge] = useState(3600);
  const [result, setResult] = useState<ActivityEntry | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [adminText, setAdminText] = useState("");
  const [adminError, setAdminError] = useState<string | null>(null);

  const create = async () => {
    if (!publicKey) return;
    const admin = publicKey;
    const entry = await run("데모 금고 만들기", async () => {
      const signatures: string[] = [];
      const issuer = issuerKeypair();
      if (IS_LOCAL) {
        setStep("발행 키와 지갑에 로컬 SOL 지급");
        if ((await connection.getBalance(issuer.publicKey)) < 0.5 * LAMPORTS_PER_SOL) {
          signatures.push(await airdrop(connection, issuer.publicKey, 2));
        }
        if ((await connection.getBalance(admin)) < 0.5 * LAMPORTS_PER_SOL) {
          signatures.push(await airdrop(connection, admin, 2));
        }
      }
      setStep("모의 자산 mUSDC, BPLR 발행 (발행 권한은 faucet으로)");
      const vault = vaultPda(program.programId, admin);
      const mints: PublicKey[] = [];
      for (const asset of DEMO_ASSETS) {
        const mint = await createMockMint(connection, issuer, asset, {
          faucet: { programId: program.programId, vault },
        });
        rememberLabel(mint, asset.symbol);
        mints.push(mint);
      }
      setStep("금고 생성, 자산 등록, faucet 열기 (지갑 서명)");
      signatures.push(
        await initializeVault(
          program,
          age,
          DEMO_ASSETS.map((asset, index) => ({ ...asset, mint: mints[index], faucetGrant: asset.grant })),
        ),
      );
      return signatures;
    });
    setStep(null);
    setResult(entry);
    if (entry.status === "done") onOpen(admin);
  };

  const open = (event: FormEvent) => {
    event.preventDefault();
    try {
      onOpen(new PublicKey(adminText.trim()));
      setAdminError(null);
    } catch {
      setAdminError("솔라나 주소 형식이 아니다. base58 주소를 붙여 넣는다.");
    }
  };

  const working = busy === "데모 금고 만들기";

  return (
    <section className="setup" aria-labelledby="setup-title">
      <div className="setup__main">
        <h1 id="setup-title">{missingAdmin ? "이 주소의 금고가 아직 없다" : "열 금고를 고른다"}</h1>
        {IS_LOCAL ? (
          <>
            <p className="setup__lead">
              {missingAdmin
                ? "로컬 validator를 새로 켜면 금고도 사라진다. 데모 금고를 다시 만들면 된다."
                : "데모 금고를 만들면 시연과 같은 자산 두 개가 든 금고가 생긴다. 지갑 서명은 한 번이다."}
            </p>

            <table className="table setup__assets">
              <caption className="visually-hidden">데모 금고에 등록할 모의 자산</caption>
              <thead>
                <tr>
                  <th scope="col">자산</th>
                  <th scope="col">토큰 표준</th>
                  <th scope="col" className="num">가격</th>
                  <th scope="col" className="num">예치 한도</th>
                  <th scope="col" className="num">비중 한도</th>
                </tr>
              </thead>
              <tbody>
                {DEMO_ASSETS.map((asset) => (
                  <tr key={asset.symbol}>
                    <th scope="row">
                      {asset.symbol}
                      {asset.isRwa && <span className="tag">RWA</span>}
                    </th>
                    <td>{asset.programId.equals(TOKEN_2022_PROGRAM_ID) ? "Token-2022" : "SPL Token"}</td>
                    <td className="num mono">{priceUsd(parseUnits(asset.usdPrice, 8))} USD</td>
                    <td className="num mono">{Number(asset.cap).toLocaleString("ko-KR")}개</td>
                    <td className="num mono">{asset.maxWeightBps / 100}%</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <fieldset className="seg">
              <legend>가격 유효 시간</legend>
              {AGE_CHOICES.map((choice) => (
                <label key={choice.secs} className="seg__option">
                  <input
                    type="radio"
                    name="price-age"
                    value={choice.secs}
                    checked={age === choice.secs}
                    onChange={() => setAge(choice.secs)}
                  />
                  <span>{choice.label}</span>
                </label>
              ))}
            </fieldset>

            <div className="setup__actions">
              {publicKey ? (
                <button type="button" className="btn btn--primary" disabled={Boolean(busy)} aria-busy={working} onClick={create}>
                  {working && <Spinner />}
                  데모 금고 만들기
                </button>
              ) : (
                <button type="button" className="btn btn--primary" onClick={() => select(DemoWalletName)}>
                  데모 지갑 연결
                </button>
              )}
              {step && (
                <p className="setup__step" role="status">
                  {step}
                </p>
              )}
            </div>
            {!publicKey && <p className="hint">Phantom이나 Solflare는 오른쪽 위 "지갑 연결"에서 고른다.</p>}
          </>
        ) : (
          <>
            <p className="setup__lead">
              {missingAdmin
                ? "devnet에 이 관리자 주소로 만든 금고가 없다. 시연 금고를 열거나 다른 주소를 넣는다."
                : "devnet에는 심사용 시연 금고가 하나 있다. 금고 주소는 관리자 주소에서 나온다."}
            </p>
            {DEFAULT_VAULT_ADMIN && (
              <div className="setup__actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => onOpen(new PublicKey(DEFAULT_VAULT_ADMIN!))}
                >
                  시연 금고 열기
                </button>
              </div>
            )}
          </>
        )}
        <Outcome entry={result} />
      </div>

      <div className="setup__side">
      {baskets}
      <form className="setup__open" onSubmit={open} noValidate>
        <h2>다른 금고 열기</h2>
        <p className="hint">금고 주소는 관리자 주소에서 나온다. 관리자 주소를 넣는다.</p>
        <label htmlFor="admin-address">관리자 주소</label>
        <div className="field-row">
          <input
            id="admin-address"
            name="admin"
            className="input mono"
            autoComplete="off"
            spellCheck={false}
            value={adminText}
            aria-invalid={Boolean(adminError)}
            aria-describedby="admin-help"
            onChange={(event) => setAdminText(event.target.value)}
          />
          <button type="submit" className="btn btn--quiet">
            열기
          </button>
        </div>
        <p id="admin-help" className="field-help" aria-live="polite">
          {adminError}
        </p>
      </form>
      </div>
    </section>
  );
}

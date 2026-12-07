import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import type { PublicKey } from "@solana/web3.js";
import { parseUnits, short } from "../lib/staple";
import { DEMO_ASSETS, airdrop, mintMock } from "../lib/vault";
import { DemoWalletAdapter, DemoWalletName, demoWalletKeys, issuerKeypair } from "./demoWallet";
import type { ActionResult, ActivityEntry, VaultView } from "./hooks";
import { labelFor } from "./labels";
import { Spinner } from "./ui";

type Run = (label: string, action: () => Promise<ActionResult>) => Promise<ActivityEntry>;

/** 로컬 validator 전용 도구: SOL 받기, 모의 토큰 받기, 데모 지갑 바꾸기. */
export function DemoTools({
  view,
  run,
  busy,
  demo,
}: {
  view: VaultView | null;
  run: Run;
  busy: string | null;
  demo: DemoWalletAdapter;
}) {
  const { connection } = useConnection();
  const { publicKey, wallet } = useWallet();
  const isDemo = wallet?.adapter.name === DemoWalletName;
  const keys = isDemo ? demoWalletKeys() : [];
  const issuer = issuerKeypair();
  const mintable = view ? view.mints.filter((info) => info.mintAuthority?.equals(issuer.publicKey)) : [];

  if (!publicKey) return null;
  const owner: PublicKey = publicKey;

  const grant = () =>
    run(`모의 토큰 받기`, async () => {
      const signatures: string[] = [];
      if ((await connection.getBalance(issuer.publicKey)) < 100_000_000) {
        signatures.push(await airdrop(connection, issuer.publicKey, 2));
      }
      for (const info of mintable) {
        const index = view!.mints.indexOf(info);
        const slot = view!.vault.assets[index];
        const symbol = labelFor(info, index);
        const preset = DEMO_ASSETS.find((asset) => asset.symbol === symbol);
        signatures.push(await mintMock(connection, issuer, info, owner, parseUnits(preset?.grant ?? "1000", slot.decimals)));
      }
      return signatures;
    });

  return (
    <div className="demo-tools" aria-label="로컬 시연 도구">
      <div className="container demo-tools__inner">
        <p className="demo-tools__label">로컬 시연 도구</p>
        <div className="demo-tools__buttons">
          <button
            type="button"
            className="btn btn--quiet btn--small"
            disabled={Boolean(busy)}
            aria-busy={busy === "SOL 2개 받기"}
            onClick={() => run("SOL 2개 받기", () => airdrop(connection, owner, 2))}
          >
            {busy === "SOL 2개 받기" && <Spinner />}
            SOL 2개 받기
          </button>
          <button
            type="button"
            className="btn btn--quiet btn--small"
            disabled={Boolean(busy) || mintable.length === 0}
            aria-busy={busy === "모의 토큰 받기"}
            title={mintable.length === 0 ? "이 브라우저의 발행 키로 만든 모의 자산이 없다" : undefined}
            onClick={grant}
          >
            {busy === "모의 토큰 받기" && <Spinner />}
            모의 토큰 받기
            {mintable.length > 0 && (
              <span className="muted">
                {" "}
                {mintable
                  .map((info) => {
                    const index = view!.mints.indexOf(info);
                    const preset = DEMO_ASSETS.find((asset) => asset.symbol === labelFor(info, index));
                    return `${preset?.grant ?? "1000"} ${labelFor(info, index)}`;
                  })
                  .join(", ")}
              </span>
            )}
          </button>
        </div>
        {isDemo && (
          <div className="demo-tools__wallets">
            <label htmlFor="demo-wallet">데모 지갑</label>
            <select
              id="demo-wallet"
              className="select"
              value={keys.findIndex((key) => key.equals(owner))}
              onChange={(event) => demo.switchTo(Number(event.target.value))}
            >
              {keys.map((key, index) => (
                <option key={key.toBase58()} value={index}>
                  {`지갑 ${index + 1}  ${short(key)}${view?.vault.admin.equals(key) ? "  (금고 관리자)" : ""}`}
                </option>
              ))}
              <option value={keys.length}>새 데모 지갑 만들기</option>
            </select>
          </div>
        )}
      </div>
    </div>
  );
}

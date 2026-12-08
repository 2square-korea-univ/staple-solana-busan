import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import type { PublicKey } from "@solana/web3.js";
import { DEVNET_SOL_FAUCET, IS_LOCAL } from "../lib/config";
import { prettyUnits, short } from "../lib/staple";
import { airdrop, claimFaucets, type FaucetState, type StapleProgram } from "../lib/vault";
import { DemoWalletAdapter, DemoWalletName, demoWalletKeys } from "./demoWallet";
import type { ActionResult, ActivityEntry, VaultView } from "./hooks";
import { labelFor } from "./labels";
import { Info, Spinner } from "./ui";

type Run = (label: string, action: () => Promise<ActionResult>) => Promise<ActivityEntry>;

const CLAIM = "모의 토큰 받기";
const AIRDROP = "SOL 2개 받기";

/**
 * 시연 도구. faucet에서 모의 토큰 받기(로컬, devnet 모두, 지갑당 한 번).
 * 로컬에서는 SOL 에어드롭과 데모 지갑 바꾸기를 더한다. devnet에서 지갑이 없으면 읽기 전용 안내를 한다.
 * 금고가 열려 있으면 시작 안내의 1단계 안에(inline), 금고가 없으면(로컬 금고 만들기 전) 상단 띠로 그린다.
 */
export function DemoTools({
  view,
  faucets,
  program,
  run,
  busy,
  demo,
  inline = false,
}: {
  view: VaultView | null;
  faucets: FaucetState[] | null;
  program: StapleProgram;
  run: Run;
  busy: string | null;
  demo: DemoWalletAdapter;
  inline?: boolean;
}) {
  const { connection } = useConnection();
  const { publicKey, wallet } = useWallet();
  const isDemo = wallet?.adapter.name === DemoWalletName;
  const keys = isDemo ? demoWalletKeys() : [];

  if (!publicKey) {
    if (inline) {
      return (
        <div className="step-tools">
          <p className="step-tools__note">
            {IS_LOCAL ? "데모 지갑 연결 뒤에 받는다" : "devnet 지갑 연결 뒤에 받는다"}
            <Info label="지갑 연결 안내">
              {IS_LOCAL
                ? "오른쪽 위에서 데모 지갑을 연결하면 받기 버튼이 나온다."
                : "Phantom이나 Solflare를 devnet으로 맞춰 연결한다. 수수료용 devnet SOL이 필요하다."}
            </Info>
          </p>
          {!IS_LOCAL && (
            <a className="btn btn--quiet btn--small" href={DEVNET_SOL_FAUCET} target="_blank" rel="noreferrer">
              devnet SOL 받기
            </a>
          )}
        </div>
      );
    }
    if (IS_LOCAL) return null;
    return (
      <div className="demo-tools" aria-label="devnet 시연 안내">
        <div className="container demo-tools__inner">
          <p className="demo-tools__note">
            지갑 없이 읽기 전용으로 보는 중이다. 예치, 상환, 모의 토큰 받기는 devnet으로 맞춘 Phantom이나 Solflare
            지갑과 수수료용 devnet SOL이 필요하다.
          </p>
          <a className="btn btn--quiet btn--small" href={DEVNET_SOL_FAUCET} target="_blank" rel="noreferrer">
            devnet SOL 받기
          </a>
        </div>
      </div>
    );
  }
  const owner: PublicKey = publicKey;

  const slots = view && faucets ? view.mints.map((info, index) => ({ info, index, faucet: faucets[index] })) : [];
  const claimable = slots.filter((slot) => slot.faucet?.open && slot.faucet.claimed === false);
  const anyOpen = slots.some((slot) => slot.faucet?.open);
  const grantText = claimable
    .map(({ info, index, faucet }) => `${prettyUnits(faucet.amountPerClaim, view!.vault.assets[index].decimals, 0)} ${labelFor(info, index)}`)
    .join(", ");

  const claim = () =>
    run(CLAIM, async () => ({
      signatures: [await claimFaucets(program, view!.mints, faucets!)],
      detail: `받은 토큰 ${grantText}`,
    }));

  const tools = (
    <>
      <div className="demo-tools__buttons">
        {IS_LOCAL ? (
          <button
            type="button"
            className="btn btn--quiet btn--small"
            disabled={Boolean(busy)}
            aria-busy={busy === AIRDROP}
            onClick={() => run(AIRDROP, () => airdrop(connection, owner, 2))}
          >
            {busy === AIRDROP && <Spinner />}
            {AIRDROP}
          </button>
        ) : (
          <a className="btn btn--quiet btn--small" href={DEVNET_SOL_FAUCET} target="_blank" rel="noreferrer">
            devnet SOL 받기
          </a>
        )}
        <button
          type="button"
          className="btn btn--quiet btn--small"
          disabled={Boolean(busy) || claimable.length === 0}
          aria-busy={busy === CLAIM}
          title={claimable.length === 0 ? (anyOpen ? "이 지갑은 이미 받았다. faucet은 지갑마다 한 번이다." : "이 금고에는 열린 faucet이 없다.") : undefined}
          onClick={claim}
        >
          {busy === CLAIM && <Spinner />}
          {claimable.length > 0 ? CLAIM : anyOpen ? "모의 토큰 받음" : CLAIM}
          {claimable.length > 0 && <span className="muted"> {grantText}</span>}
        </button>
      </div>
      {anyOpen && !inline && <p className="demo-tools__note">faucet은 지갑마다 한 번이다.</p>}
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
    </>
  );

  if (inline) return <div className="step-tools">{tools}</div>;
  return (
    <div className="demo-tools" aria-label="시연 도구">
      <div className="container demo-tools__inner">
        <p className="demo-tools__label">{IS_LOCAL ? "로컬 시연 도구" : "devnet 시연 도구"}</p>
        {tools}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import type { PublicKey } from "@solana/web3.js";
import { useAnchorWallet, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { CLUSTER, IS_LOCAL, LANDING_URL, PROGRAM_ID, RPC_URL } from "../lib/config";
import { makeProgram, readOnlyWallet } from "../lib/vault";
import { Actions, receiptInfos, useActionTab } from "./Actions";
import { Activity } from "./Activity";
import { BasketSetup, VaultSwitcher, useBasketCreator } from "./Baskets";
import { DemoTools } from "./DemoTools";
import type { DemoWalletAdapter } from "./demoWallet";
import { Guide, type Step } from "./Guide";
import { Holdings } from "./Holdings";
import {
  type ActionResult,
  useActions,
  useChainStatus,
  useFaucets,
  useHoldings,
  useKnownVaults,
  useNow,
  useVault,
  useVaultAdmin,
} from "./hooks";
import { Setup } from "./Setup";
import { labelFor } from "./labels";
import { VaultDetails, VaultSummary } from "./VaultOverview";
import { VenueCard } from "./Venues";
import { WalletMenu } from "./WalletMenu";

const host = (() => {
  try {
    return new URL(RPC_URL).host;
  } catch {
    return RPC_URL;
  }
})();

export function App({ demo }: { demo: DemoWalletAdapter }) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const anchorWallet = useAnchorWallet();
  const program = useMemo(
    () => makeProgram(connection, anchorWallet ?? readOnlyWallet, PROGRAM_ID),
    [connection, anchorWallet],
  );
  const [admin, setAdmin] = useVaultAdmin();
  const [chain, recheck] = useChainStatus(connection);
  const vaultQuery = useVault(program, admin, chain === "ok");
  const [refreshKey, setRefreshKey] = useState(0);
  const now = useNow();

  const refresh = vaultQuery.refresh;
  const onSettled = useCallback(() => {
    refresh();
    setRefreshKey((value) => value + 1);
  }, [refresh]);
  const actions = useActions(onSettled);
  const run = useCallback(
    (label: string, action: () => Promise<ActionResult>) => actions.run(label, publicKey, action),
    [actions, publicKey],
  );

  const view = vaultQuery.state.status === "ready" ? vaultQuery.state.data : null;
  const [known, rememberVault] = useKnownVaults();
  useEffect(() => {
    if (view) rememberVault(view.vault.admin, view.vault.name);
  }, [view, rememberVault]);
  const creator = useBasketCreator(run, (usd: PublicKey, sol: PublicKey) => {
    rememberVault(sol, "staple-sol");
    rememberVault(usd, "staple-usd");
    setAdmin(usd);
  });
  // 지갑 잔액은 자산 mint 순서대로, 그 뒤에 in-kind로 받을 수 있는 cToken mint를 붙여 읽는다.
  const receipts = view ? receiptInfos(view) : [];
  const holdings = useHoldings(
    connection,
    publicKey,
    [...(view?.mints ?? []), ...receipts.map((entry) => entry.info)],
    view?.vault.shareMint ?? null,
    refreshKey,
  );
  const faucets = useFaucets(program, view?.vault.address ?? null, view?.mints ?? [], publicKey, refreshKey);
  const [tab, chooseTab] = useActionTab();

  // 시작 안내에서 지금 할 단계. STAPLE이 있으면 상환, 모의 토큰이 있으면 예치, 아니면 받기.
  const step: Step =
    publicKey && holdings ? (holdings.staple > 0n ? 2 : holdings.assets.some((amount) => amount > 0n) ? 1 : 0) : 0;
  const tools = (inline: boolean) => (
    <DemoTools view={view} faucets={faucets} program={program} run={run} busy={actions.busy} demo={demo} inline={inline} />
  );

  return (
    <>
      <header className="bar">
        <div className="container bar__inner">
          <a className="wordmark" href={LANDING_URL} aria-label="STAPLE 소개 페이지">
            staple
          </a>
          <p className="bar__network" role="status">
            <span className="bar__cluster">{CLUSTER}</span>
            <span className="bar__host">{host}</span>
            <span className={chain === "ok" ? "live" : chain === "checking" ? "muted" : "stale"}>
              {chain === "ok" ? "연결됨" : chain === "checking" ? "확인 중" : chain === "down" ? "응답 없음" : "프로그램 없음"}
            </span>
          </p>
          <WalletMenu sol={holdings?.sol ?? null} />
        </div>
      </header>

      {/* 금고가 열리면 시연 도구는 시작 안내 1단계 안으로 들어간다. 띠는 금고를 고르거나 만드는 화면에만 둔다. */}
      {chain === "ok" && vaultQuery.state.status === "ready" && !view && tools(false)}

      <main className="container main">
        {chain === "checking" && <div className="skeleton" aria-busy="true" aria-label="네트워크 확인 중" />}

        {chain === "down" && (
          <section className="state" role="alert">
            <h1>RPC에 닿지 않는다</h1>
            {IS_LOCAL ? (
              <>
                <p>
                  <span className="mono">{RPC_URL}</span>에서 응답이 없다. 저장소 루트에서 로컬 validator를 켠다.
                </p>
                <pre className="code">bash app/scripts/localnet.sh</pre>
              </>
            ) : (
              <p>
                <span className="mono">{RPC_URL}</span>에서 응답이 없다. 공개 devnet RPC가 잠시 요청을 막았을 수 있다.
                조금 뒤 다시 확인한다.
              </p>
            )}
            <button type="button" className="btn btn--quiet" onClick={recheck}>
              다시 확인
            </button>
          </section>
        )}

        {chain === "no-program" && (
          <section className="state" role="alert">
            <h1>프로그램이 배포돼 있지 않다</h1>
            <p>
              <span className="mono">{PROGRAM_ID.toBase58()}</span> 계정이 이 네트워크({CLUSTER})에 없다.
              {IS_LOCAL ? " 아래 스크립트가 프로그램을 배포한다." : " devnet 배포 전이다."}
            </p>
            {IS_LOCAL && <pre className="code">bash app/scripts/localnet.sh</pre>}
            <button type="button" className="btn btn--quiet" onClick={recheck}>
              다시 확인
            </button>
          </section>
        )}

        {chain === "ok" && vaultQuery.state.status === "loading" && (
          <div className="skeleton" aria-busy="true" aria-label="금고 읽는 중" />
        )}

        {chain === "ok" && vaultQuery.state.status === "error" && (
          <section className="state" role="alert">
            <h1>{vaultQuery.state.error.title}</h1>
            <p>{vaultQuery.state.error.detail}</p>
            <button type="button" className="btn btn--quiet" onClick={vaultQuery.refresh}>
              다시 읽기
            </button>
          </section>
        )}

        {chain === "ok" && known.length > 0 && (
          <VaultSwitcher known={known} current={admin} onPick={setAdmin} creator={creator} busy={actions.busy} />
        )}

        {chain === "ok" && vaultQuery.state.status === "ready" && !view && (
          <Setup
            program={program}
            run={run}
            busy={actions.busy}
            onOpen={setAdmin}
            missingAdmin={admin}
            baskets={<BasketSetup creator={creator} busy={actions.busy} />}
          />
        )}

        {view && (
          <Guide
            current={step}
            symbols={view.mints.map((info, index) => labelFor(info, index))}
            share={view.vault.name}
            lent={view.vault.positions.length > 0}
            faucet={tools(true)}
            onTab={chooseTab}
          />
        )}

        {view && (
          <div className={view.vault.venues.length > 0 ? "workspace workspace--tall" : "workspace"}>
            <div className="workspace__summary">
              <VaultSummary view={view} />
            </div>
            <aside className="workspace__side">
              <Actions
                key={publicKey?.toBase58() ?? "read-only"}
                tab={tab}
                onTab={chooseTab}
                view={view}
                program={program}
                holdings={holdings}
                wallet={publicKey}
                run={run}
                busy={actions.busy}
              />
              <Holdings view={view} holdings={holdings} receipts={receipts} />
            </aside>
            <div className="workspace__details">
              <VaultDetails
                view={view}
                now={now}
                venues={view.vault.venues.length > 0 ? <VenueCard view={view} run={run} busy={actions.busy} /> : null}
              />
            </div>
          </div>
        )}

        {chain === "ok" && <Activity entries={actions.entries} />}

        {view && (
          <p className="footnote">
            다른 금고를 보려면{" "}
            <button type="button" className="link-button" onClick={() => setAdmin(null)}>
              금고 고르기
            </button>
            . 모의 토큰만 쓰는 시연이다. 외부 감사 전이라 실제 자산을 넣지 않는다.
          </p>
        )}
      </main>
    </>
  );
}

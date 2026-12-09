import { useState, type MouseEvent } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { Keypair, PublicKey } from "@solana/web3.js";
import { IS_LOCAL, PROGRAM_ID } from "../lib/config";
import { createSolBasket, createUsdBasket, type BasketReport } from "../lib/baskets";
import type { ActionResult, ActivityEntry, KnownVault } from "./hooks";
import { rememberLabel } from "./labels";
import { readJson, writeJson } from "./storage";
import { Info, Outcome, Spinner } from "./ui";

type Run = (label: string, action: () => Promise<ActionResult>) => Promise<ActivityEntry>;

export const CREATE_BASKETS = "바스켓 데모 만들기";

/**
 * 이 브라우저가 만든 바스켓 데모의 관리자 키. 관리자이자 배분 담당이고 모의 랜딩처의 운영자다.
 * 로컬 시연 전용이다(랜딩처 사용률 바꾸기에 쓴다). 실제 자산을 넣으면 안 된다.
 */
export function basketKey(admin: PublicKey): Keypair | null {
  const secret = readJson<Record<string, number[]>>("basketKeys", {})[admin.toBase58()];
  return secret ? Keypair.fromSecretKey(Uint8Array.from(secret)) : null;
}

function remember(keypair: Keypair, report: BasketReport) {
  const stored = readJson<Record<string, number[]>>("basketKeys", {});
  stored[keypair.publicKey.toBase58()] = Array.from(keypair.secretKey);
  writeJson("basketKeys", stored);
  for (const { mint, symbol } of report.mints) rememberLabel(mint, symbol);
}

/** staple-usd와 staple-sol 데모를 이 브라우저의 키로 만든다. 지갑 서명은 없다. */
export function useBasketCreator(run: Run, onCreated: (usd: PublicKey, sol: PublicKey) => void) {
  const { connection } = useConnection();
  const [step, setStep] = useState<string | null>(null);
  const [result, setResult] = useState<ActivityEntry | null>(null);

  const create = async () => {
    const usd = Keypair.generate();
    const sol = Keypair.generate();
    const entry = await run(CREATE_BASKETS, async () => {
      remember(usd, await createUsdBasket(connection, PROGRAM_ID, usd, (text) => setStep(`staple-usd: ${text}`)));
      remember(sol, await createSolBasket(connection, PROGRAM_ID, sol, (text) => setStep(`staple-sol: ${text}`)));
      return { signatures: [], detail: "staple-usd와 staple-sol을 만들었다" };
    });
    setStep(null);
    setResult(entry);
    if (entry.status === "done") onCreated(usd.publicKey, sol.publicKey);
  };
  return { create, step, result };
}

export type BasketCreator = ReturnType<typeof useBasketCreator>;

const nameFor = (entry: KnownVault) => (entry.name === "STAPLE" || entry.name === "" ? "시연 금고" : entry.name);

/**
 * 금고 고르기: 이 브라우저가 아는 금고를 탭처럼 늘어놓는다. 고른 금고는 주소의 ?admin=에 남는다.
 * 로컬에서 바스켓이 아직 없으면 끝에 "바스켓 데모 만들기"를 둔다.
 */
export function VaultSwitcher({
  known,
  current,
  onPick,
  creator,
  busy,
}: {
  known: KnownVault[];
  current: PublicKey | null;
  onPick: (admin: PublicKey) => void;
  creator: BasketCreator;
  busy: string | null;
}) {
  const canCreate = IS_LOCAL && !(known.some((entry) => entry.name === "staple-usd") && known.some((entry) => entry.name === "staple-sol"));
  if (known.length < 2 && !canCreate) return null;
  const working = busy === CREATE_BASKETS;
  const pick = (event: MouseEvent<HTMLAnchorElement>, admin: string) => {
    event.preventDefault();
    onPick(new PublicKey(admin));
  };

  return (
    <nav className="switcher" aria-label="금고 고르기">
      {known.length > 0 && (
        <ul className="switcher__list">
          {known.map((entry) => {
            const here = current?.toBase58() === entry.admin;
            return (
              <li key={entry.admin}>
                <a
                  className="switcher__item"
                  href={`?admin=${entry.admin}`}
                  aria-current={here ? "page" : undefined}
                  onClick={(event) => pick(event, entry.admin)}
                >
                  {nameFor(entry)}
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {canCreate && (
        <div className="switcher__create">
          <button type="button" className="btn btn--quiet btn--small" disabled={Boolean(busy)} aria-busy={working} onClick={creator.create}>
            {working && <Spinner />}
            {CREATE_BASKETS}
          </button>
          <Info align="end">
            staple-usd(달러 스테이블 4종, 모의 랜딩처 세 곳)와 staple-sol(wSOL과 LST 3종)을 이 브라우저의 데모 키로 만든다.
            지갑 서명은 없고 로컬에서 30초쯤 걸린다.
          </Info>
          {creator.step && (
            <p className="setup__step" role="status">
              {creator.step}
            </p>
          )}
        </div>
      )}
      {creator.result?.status === "failed" && <Outcome entry={creator.result} />}
    </nav>
  );
}

/** 금고가 없을 때(처음 화면) 보이는 바스켓 데모 카드. */
export function BasketSetup({ creator, busy }: { creator: BasketCreator; busy: string | null }) {
  if (!IS_LOCAL) return null;
  const working = busy === CREATE_BASKETS;
  return (
    <section className="setup__open" aria-labelledby="basket-setup-title">
      <h2 id="basket-setup-title">바스켓 데모</h2>
      <p className="hint">
        staple-usd는 달러 스테이블 4종을 담고 모의 랜딩처 세 곳에 나눠 빌려준다. staple-sol은 SOL과 LST 3종을 담는다.
      </p>
      <button type="button" className="btn btn--soft" disabled={Boolean(busy)} aria-busy={working} onClick={creator.create}>
        {working && <Spinner />}
        {CREATE_BASKETS}
      </button>
      {creator.step && (
        <p className="setup__step" role="status">
          {creator.step}
        </p>
      )}
      <Outcome entry={creator.result} />
    </section>
  );
}

import { useCallback, useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { LAMPORTS_PER_SOL, type PublicKey } from "@solana/web3.js";
import { IS_LOCAL } from "../lib/config";
import {
  PRICE_DECIMALS,
  SHARE_DECIMALS,
  assetValue,
  expectedRedeem,
  expectedShares,
  formatUnits,
  parseUnits,
  prettyUnits,
  sharePrice,
  navOf,
  usdRough,
  weightAfterDeposit,
} from "../lib/staple";
import {
  airdrop,
  createMockMint,
  deposit,
  fetchHoldings,
  redeem,
  registerAsset,
  setAssetConfig,
  setPrice,
  type Holdings,
  type StapleProgram,
} from "../lib/vault";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { issuerKeypair } from "./demoWallet";
import type { ActionResult, ActivityEntry, VaultView } from "./hooks";
import { labelFor, rememberLabel } from "./labels";
import { Info, Outcome, Spinner, TokenMark } from "./ui";

type Run = (label: string, action: () => Promise<ActionResult>) => Promise<ActivityEntry>;

type Props = {
  view: VaultView;
  program: StapleProgram;
  holdings: Holdings | null;
  wallet: PublicKey | null;
  run: Run;
  busy: string | null;
};

const TABS = [
  { id: "deposit", label: "예치" },
  { id: "redeem", label: "상환" },
  { id: "admin", label: "관리자" },
] as const;
export type Tab = (typeof TABS)[number]["id"];

function initialTab(): Tab {
  const value = new URLSearchParams(window.location.search).get("tab");
  return TABS.some((tab) => tab.id === value) ? (value as Tab) : "deposit";
}

/** 작업 카드의 탭. 주소의 ?tab=에 남겨 새로고침해도 같은 탭이 열린다. 시작 안내의 단계 버튼도 이 탭을 바꾼다. */
export function useActionTab(): [Tab, (next: Tab, focus?: boolean) => void] {
  const [tab, setTab] = useState<Tab>(initialTab);
  const choose = useCallback((next: Tab, focus = false) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
    if (focus) document.getElementById(`tab-${next}`)?.focus();
  }, []);
  return [tab, choose];
}

/** 입력 문자열을 정수 수량으로. 비었거나 잘못되면 null과 이유. */
function readAmount(text: string, decimals: number): { value: bigint | null; error: string | null } {
  if (!text.trim()) return { value: null, error: null };
  try {
    const value = parseUnits(text, decimals);
    return value > 0n ? { value, error: null } : { value: null, error: "0보다 큰 수량을 넣는다." };
  } catch (error) {
    return { value: null, error: (error as Error).message };
  }
}

export function Actions({ tab, onTab, ...props }: Props & { tab: Tab; onTab: (next: Tab, focus?: boolean) => void }) {
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = TABS.findIndex((item) => item.id === tab);
    const next = TABS[(index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    onTab(next.id, true);
  };

  return (
    <section className="card actions" aria-label="금고 작업">
      <div className="tabs" role="tablist" aria-label="작업" onKeyDown={onKey}>
        {TABS.map((item) => (
          <button
            key={item.id}
            id={`tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            className={item.id === "admin" ? "tabs__tab tabs__tab--minor" : "tabs__tab"}
            onClick={() => onTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="actions__panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "deposit" && <DepositForm {...props} />}
        {tab === "redeem" && <RedeemForm {...props} />}
        {tab === "admin" && <AdminForms {...props} />}
      </div>
    </section>
  );
}

function SwapArrow() {
  return (
    <span className="swap__arrow" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="16" height="16" focusable="false">
        <path d="M8 3v10M4 9l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function AssetPicker({
  view,
  value,
  onChange,
  name,
  legend = "자산",
}: {
  view: VaultView;
  value: number;
  onChange: (index: number) => void;
  name: string;
  legend?: string;
}) {
  return (
    <fieldset className="seg seg--block">
      <legend>{legend}</legend>
      {view.vault.assets.map((slot, index) => (
        <label key={slot.mint.toBase58()} className="seg__option">
          <input type="radio" name={name} value={index} checked={value === index} onChange={() => onChange(index)} />
          <span>
            <TokenMark symbol={labelFor(view.mints[index], index)} tone={index} size="s" />
            {labelFor(view.mints[index], index)}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function DepositForm({ view, program, holdings, wallet, run, busy }: Props) {
  const [index, setIndex] = useState(0);
  const [text, setText] = useState("");
  const [result, setResult] = useState<ActivityEntry | null>(null);
  const { vault, mints } = view;
  const slot = vault.assets[index];
  const symbol = labelFor(mints[index], index);
  const balance = holdings?.assets[index] ?? null;
  const amount = readAmount(text, slot?.decimals ?? 0);

  const preview = useMemo(() => {
    if (!slot || amount.value === null) return null;
    const value = assetValue(amount.value, slot.price, slot.decimals, false);
    const out = expectedShares(vault, value);
    const weight = weightAfterDeposit(vault, index, amount.value);
    return {
      value,
      out,
      weight,
      overWeight: slot.maxWeightBps < 10_000 && weight > slot.maxWeightBps,
      overCap: slot.balance + amount.value > slot.depositCap,
      overBalance: balance !== null && amount.value > balance,
    };
  }, [slot, amount.value, vault, index, balance]);

  if (!slot) return <p className="hint">등록된 자산이 없다. 관리자 탭에서 자산을 등록한다.</p>;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (amount.value === null || !preview) return;
    const minOut = preview.out > 0n ? (preview.out * 995n) / 1000n : 0n;
    const label = `${prettyUnits(amount.value, slot.decimals, 0)} ${symbol} 예치`;
    const connection = program.provider.connection;
    const entry = await run(label, async () => {
      const before = await fetchHoldings(connection, wallet!, [], vault.shareMint);
      const signature = await deposit(program, vault, mints[index], amount.value!, minOut);
      const after = await fetchHoldings(connection, wallet!, [], vault.shareMint);
      return { signatures: [signature], detail: `받은 STAPLE ${prettyUnits(after.staple - before.staple, SHARE_DECIMALS, 2)}` };
    });
    setResult(entry);
    if (entry.status === "done") setText("");
  };

  const working = busy?.endsWith(" 예치") ?? false;

  return (
    <form className="form" onSubmit={submit} noValidate>
      <AssetPicker view={view} value={index} onChange={(next) => { setIndex(next); setText(""); }} name="deposit-asset" legend="넣을 자산" />
      <div className="swap">
      <div className="field well">
        <div className="field__top">
          <label htmlFor="deposit-amount">넣을 수량</label>
          {balance !== null && (
            <button type="button" className="link-button" onClick={() => setText(formatUnits(balance, slot.decimals))}>
              지갑 {prettyUnits(balance, slot.decimals, 0)} {symbol}
            </button>
          )}
        </div>
        <div className="input-unit">
          <input
            id="deposit-amount"
            name="amount"
            className="input input--amount"
            placeholder="0.00"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={Boolean(amount.error)}
            aria-describedby="deposit-help"
            onChange={(event) => setText(event.target.value)}
          />
          <span className="input-unit__unit">
            <TokenMark symbol={symbol} tone={index} size="s" />
            {symbol}
          </span>
        </div>
        <p id="deposit-help" className="field-help" aria-live="polite">
          {amount.error}
        </p>
      </div>
      <SwapArrow />
      <div className="well receive" aria-live="polite">
        <p className="receive__label">
          받을 STAPLE
          <Info label="예치 설명">자산을 넣으면 넣은 가치만큼 STAPLE을 받는다.</Info>
        </p>
        <p className="receive__value">
          <span className="receive__figure num">{prettyUnits(preview && preview.out > 0n ? preview.out : 0n, SHARE_DECIMALS, 2)}</span>
          <span className="receive__token">
            <TokenMark symbol="STAPLE" tone="share" size="s" />
            STAPLE
          </span>
        </p>
      </div>
      </div>

      <dl className="preview">
        <div>
          <dt>예치 가치</dt>
          <dd>{usdRough(preview?.value ?? 0n)} USD</dd>
        </div>
        <div>
          <dt>예치 뒤 {symbol} 비중</dt>
          <dd className={preview?.overWeight ? "warn" : undefined}>
            {preview ? `${(preview.weight / 100).toFixed(1)}%` : "0.0%"}{" "}
            <span className="muted">한도 {slot.maxWeightBps / 100}%</span>
          </dd>
        </div>
      </dl>
      {vault.totalShares === 0n && <p className="hint">첫 예치는 1 USD당 1 STAPLE이고, 0.001 STAPLE은 금고에 잠근다.</p>}
      {preview?.overWeight && (
        <p className="notice">이 예치는 비중 한도를 넘어 프로그램이 거절한다. 보내 보면 거절 사유가 그대로 나온다.</p>
      )}
      {preview?.overCap && <p className="notice">이 예치는 자산별 예치 한도를 넘어 프로그램이 거절한다.</p>}
      {preview?.overBalance && <p className="notice">지갑 잔액보다 많다. 시작 안내 1단계에서 모의 토큰을 받는다.</p>}
      {!slot.depositsEnabled && <p className="notice">관리자가 이 자산의 예치를 껐다.</p>}

      <button type="submit" className="btn btn--primary btn--block" disabled={!wallet || amount.value === null || Boolean(busy)} aria-busy={working}>
        {working && <Spinner />}
        {wallet ? "예치하기" : "지갑을 먼저 연결한다"}
      </button>
      <Outcome entry={result} />
    </form>
  );
}

function RedeemForm({ view, program, holdings, wallet, run, busy }: Props) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ActivityEntry | null>(null);
  const { vault, mints } = view;
  const balance = holdings?.staple ?? null;
  const amount = readAmount(text, SHARE_DECIMALS);
  const price = view.nav?.sharePriceUsd ?? sharePrice(navOf(vault), vault.totalShares);
  const payout = amount.value !== null ? expectedRedeem(vault, amount.value) : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (amount.value === null || !payout) return;
    const minimums = payout.map((value) => (value * 995n) / 1000n);
    const label = `${prettyUnits(amount.value, SHARE_DECIMALS, 0)} STAPLE 상환`;
    const connection = program.provider.connection;
    const entry = await run(label, async () => {
      const before = await fetchHoldings(connection, wallet!, mints, null);
      const signature = await redeem(program, vault, mints, amount.value!, minimums);
      const after = await fetchHoldings(connection, wallet!, mints, null);
      const received = vault.assets
        .map((slot, i) => `${prettyUnits(after.assets[i] - before.assets[i], slot.decimals, 2)} ${labelFor(mints[i], i)}`)
        .join(" + ");
      return { signatures: [signature], detail: `받은 자산 ${received}` };
    });
    setResult(entry);
    if (entry.status === "done") setText("");
  };

  const working = busy?.endsWith(" 상환") ?? false;

  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="swap">
      <div className="field well">
        <div className="field__top">
          <label htmlFor="redeem-amount">돌려줄 STAPLE</label>
          {balance !== null && (
            <button type="button" className="link-button" onClick={() => setText(formatUnits(balance, SHARE_DECIMALS))}>
              보유 {prettyUnits(balance, SHARE_DECIMALS, 2)}
            </button>
          )}
        </div>
        <div className="input-unit">
          <input
            id="redeem-amount"
            name="shares"
            className="input input--amount"
            placeholder="0.00"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={Boolean(amount.error)}
            aria-describedby="redeem-help"
            onChange={(event) => setText(event.target.value)}
          />
          <span className="input-unit__unit">
            <TokenMark symbol="STAPLE" tone="share" size="s" />
            STAPLE
          </span>
        </div>
        <p id="redeem-help" className="field-help" aria-live="polite">
          {amount.error}
        </p>
      </div>
      <SwapArrow />
      <div className="well receive" aria-live="polite">
        <p className="receive__label">
          받을 자산
          <Info label="상환 설명">STAPLE을 돌려주면(소각) 금고의 모든 자산을 내 지분만큼 그대로 받는다. 상환은 가격을 쓰지 않는다.</Info>
        </p>
        <ul className="receive__list">
          {vault.assets.map((slot, index) => (
            <li key={slot.mint.toBase58()} className="receive__value">
              <span className="receive__figure receive__figure--s num">{prettyUnits(payout ? payout[index] : 0n, slot.decimals, 2)}</span>
              <span className="receive__token">
                <TokenMark symbol={labelFor(mints[index], index)} tone={index} size="s" />
                {labelFor(mints[index], index)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      </div>

      <dl className="preview">
        <div>
          <dt>지금 가격으로 환산</dt>
          <dd>{usdRough(((amount.value ?? 0n) * price) / 10n ** BigInt(SHARE_DECIMALS))} USD</dd>
        </div>
      </dl>
      {balance !== null && amount.value !== null && amount.value > balance && (
        <p className="notice">보유한 STAPLE보다 많다.</p>
      )}

      <button type="submit" className="btn btn--primary btn--block" disabled={!wallet || amount.value === null || Boolean(busy)} aria-busy={working}>
        {working && <Spinner />}
        {wallet ? "상환하기" : "지갑을 먼저 연결한다"}
      </button>
      <Outcome entry={result} />
    </form>
  );
}

function AdminForms({ view, program, wallet, run, busy }: Props) {
  const { vault, mints } = view;
  const isAdmin = Boolean(wallet && wallet.equals(vault.admin));
  const [index, setIndex] = useState(0);
  const slot = vault.assets[index];
  const symbol = labelFor(mints[index], index);
  const [priceText, setPriceText] = useState("");
  const [capText, setCapText] = useState("");
  const [weightText, setWeightText] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [result, setResult] = useState<ActivityEntry | null>(null);

  useEffect(() => {
    if (!slot) return;
    setPriceText(formatUnits(slot.price, PRICE_DECIMALS).replace(/0+$/, "").replace(/\.$/, ""));
    setCapText(formatUnits(slot.depositCap, slot.decimals).replace(/\.?0+$/, ""));
    setWeightText(String(slot.maxWeightBps / 100));
    setEnabled(slot.depositsEnabled);
    // 슬롯을 바꿀 때만 채운다. 주기적인 새로 읽기가 입력을 덮지 않게 한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, vault.address.toBase58()]);

  const submitPrice = async (event: FormEvent) => {
    event.preventDefault();
    setResult(await run(`${symbol} 가격 ${priceText} USD로 갱신`, () => setPrice(program, vault, slot.mint, priceText)));
  };

  const submitConfig = async (event: FormEvent) => {
    event.preventDefault();
    setResult(
      await run(`${symbol} 한도 변경`, async () => {
        const bps = Math.round(Number(weightText) * 100);
        if (!Number.isFinite(bps)) throw new Error("비중 한도는 숫자로 넣는다");
        return setAssetConfig(program, vault, slot.mint, parseUnits(capText, slot.decimals), bps, enabled);
      }),
    );
  };

  return (
    <div className="form">
      <p className={isAdmin ? "hint" : "notice"}>
        {isAdmin
          ? "연결한 지갑이 이 금고의 관리자다. 관리자는 가격과 한도를 바꾼다. 예치된 자산을 꺼내거나 상환을 끄는 명령은 없다."
          : "연결한 지갑은 관리자가 아니다. 보내면 프로그램이 Unauthorized로 거절한다. 권한 검사를 직접 확인할 수 있다."}
      </p>
      {slot && (
        <>
          <AssetPicker view={view} value={index} onChange={setIndex} name="admin-asset" />
          <form className="subform" onSubmit={submitPrice} noValidate>
            <h2 className="subform__title">가격 쓰기</h2>
            <div className="field">
              <label htmlFor="admin-price">{symbol} 1개 가격</label>
              <div className="input-unit">
                <input
                  id="admin-price"
                  name="price"
                  className="input"
                  inputMode="decimal"
                  autoComplete="off"
                  value={priceText}
                  onChange={(event) => setPriceText(event.target.value)}
                />
                <span className="input-unit__unit">USD</span>
              </div>
            </div>
            <button type="submit" className="btn btn--quiet btn--block" disabled={!wallet || Boolean(busy)}>
              가격 쓰기
            </button>
          </form>

          <form className="subform" onSubmit={submitConfig} noValidate>
            <h2 className="subform__title">한도</h2>
            <div className="field-pair">
              <div className="field">
                <label htmlFor="admin-cap">예치 한도</label>
                <input id="admin-cap" name="cap" className="input" inputMode="decimal" autoComplete="off" value={capText} onChange={(event) => setCapText(event.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="admin-weight">비중 한도(%)</label>
                <input id="admin-weight" name="weight" className="input" inputMode="decimal" autoComplete="off" value={weightText} onChange={(event) => setWeightText(event.target.value)} />
              </div>
            </div>
            <label className="check">
              <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
              <span>예치 받기</span>
            </label>
            <button type="submit" className="btn btn--quiet btn--block" disabled={!wallet || Boolean(busy)}>
              한도 저장
            </button>
          </form>
        </>
      )}
      {IS_LOCAL && <AddMockAsset {...{ view, program, wallet, run, busy }} onDone={setResult} />}
      <Outcome entry={result} />
    </div>
  );
}

function AddMockAsset({
  view,
  program,
  wallet,
  run,
  busy,
  onDone,
}: Pick<Props, "view" | "program" | "wallet" | "run" | "busy"> & { onDone: (entry: ActivityEntry) => void }) {
  const [symbol, setSymbol] = useState("");
  const [price, setPriceText] = useState("1");
  const [weight, setWeight] = useState("30");
  const [rwa, setRwa] = useState(true);
  const full = view.vault.assets.length >= 8;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = symbol.trim() || `ASSET${view.vault.assets.length + 1}`;
    const entry = await run(`모의 자산 ${name} 등록`, async () => {
      const issuer = issuerKeypair();
      const asset = {
        symbol: name,
        name: `${name} (mock)`,
        decimals: 6,
        programId: rwa ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID,
        usdPrice: price,
        cap: "1000000",
        maxWeightBps: Math.round(Number(weight) * 100),
        isRwa: rwa,
        grant: "1000",
      };
      const connection = program.provider.connection;
      if ((await connection.getBalance(issuer.publicKey)) < 0.1 * LAMPORTS_PER_SOL) {
        await airdrop(connection, issuer.publicKey, 2);
      }
      const mint = await createMockMint(connection, issuer, asset, {
        faucet: { programId: program.programId, vault: view.vault.address },
      });
      rememberLabel(mint, name);
      return registerAsset(program, view.vault, { ...asset, mint, faucetGrant: asset.grant });
    });
    onDone(entry);
    if (entry.status === "done") setSymbol("");
  };

  return (
    <form className="subform" onSubmit={submit} noValidate>
      <h2 className="subform__title">모의 자산 등록</h2>
      <p className="hint">새 모의 토큰을 만들어 이 금고에 등록하고 faucet을 연다(지갑마다 1,000개). 슬롯은 8개까지다.</p>
      <div className="field-pair">
        <div className="field">
          <label htmlFor="new-symbol">기호</label>
          <input id="new-symbol" name="symbol" className="input" autoComplete="off" maxLength={10} value={symbol} onChange={(event) => setSymbol(event.target.value.toUpperCase())} />
        </div>
        <div className="field">
          <label htmlFor="new-price">가격(USD)</label>
          <input id="new-price" name="price" className="input" inputMode="decimal" autoComplete="off" value={price} onChange={(event) => setPriceText(event.target.value)} />
        </div>
      </div>
      <div className="field-pair">
        <div className="field">
          <label htmlFor="new-weight">비중 한도(%)</label>
          <input id="new-weight" name="weight" className="input" inputMode="decimal" autoComplete="off" value={weight} onChange={(event) => setWeight(event.target.value)} />
        </div>
        <label className="check check--field">
          <input type="checkbox" checked={rwa} onChange={(event) => setRwa(event.target.checked)} />
          <span>RWA 슬롯 (Token-2022)</span>
        </label>
      </div>
      <button type="submit" className="btn btn--quiet btn--block" disabled={!wallet || full || Boolean(busy)}>
        {full ? "슬롯 8개가 찼다" : "발행하고 등록하기"}
      </button>
    </form>
  );
}

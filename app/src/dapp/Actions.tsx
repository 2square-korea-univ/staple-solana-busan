import { useCallback, useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { LAMPORTS_PER_SOL, type PublicKey } from "@solana/web3.js";
import { NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { IS_LOCAL } from "../lib/config";
import {
  basketTable,
  liveRates,
  maxRedeemable,
  minimumsOf,
  planRedeem,
  redeemBasket,
  type RedeemPlan,
} from "../lib/baskets";
import {
  PRICE_DECIMALS,
  SHARE_DECIMALS,
  assetValue,
  expectedShares,
  formatUnits,
  parseUnits,
  prettyUnits,
  usd,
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
  type MintInfo,
  type StapleProgram,
} from "../lib/vault";
import { issuerKeypair } from "./demoWallet";
import type { ActionResult, ActivityEntry, VaultView } from "./hooks";
import { labelFor, rememberLabel } from "./labels";
import { money } from "./format";
import { Info, Outcome, Spinner } from "./ui";
import { figures } from "./VaultOverview";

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

/** 바스켓은 관리자 탭이 없다(관리자 키가 이 브라우저의 데모 키라 지갑으로 서명하지 않는다). */
const tabsFor = (view: VaultView) => (view.vault.name === "STAPLE" ? TABS : TABS.filter((item) => item.id !== "admin"));

export function Actions({ tab, onTab, ...props }: Props & { tab: Tab; onTab: (next: Tab, focus?: boolean) => void }) {
  const tabs = tabsFor(props.view);
  const shown = tabs.some((item) => item.id === tab) ? tab : "deposit";
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const index = tabs.findIndex((item) => item.id === shown);
    const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    onTab(next.id, true);
  };

  return (
    <section className="actions" aria-label="금고 작업">
      <div className="tabs" role="tablist" aria-label="작업" onKeyDown={onKey}>
        {tabs.map((item) => (
          <button
            key={item.id}
            id={`tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={shown === item.id}
            aria-controls={`panel-${item.id}`}
            tabIndex={shown === item.id ? 0 : -1}
            className={item.id === "admin" ? "tabs__tab tabs__tab--minor" : "tabs__tab"}
            onClick={() => onTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="actions__panel" role="tabpanel" id={`panel-${shown}`} aria-labelledby={`tab-${shown}`}>
        {shown === "deposit" && <DepositForm {...props} />}
        {shown === "redeem" && <RedeemForm {...props} />}
        {shown === "admin" && <AdminForms {...props} />}
      </div>
    </section>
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
          <span>{labelFor(view.mints[index], index)}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** wSOL 예치에 쓸 수 있는 양: wSOL 계정 + 지갑 SOL에서 수수료·임대료 몫(0.05 SOL)을 뺀 것. */
const SOL_RESERVE = 50_000_000n;
function spendable(holdings: Holdings | null, view: VaultView, index: number): bigint | null {
  if (!holdings) return null;
  const held = holdings.assets[index] ?? 0n;
  if (!view.vault.assets[index]?.mint.equals(NATIVE_MINT)) return held;
  return held + (holdings.sol > SOL_RESERVE ? holdings.sol - SOL_RESERVE : 0n);
}

function DepositForm({ view, program, holdings, wallet, run, busy }: Props) {
  const [index, setIndex] = useState(0);
  const [text, setText] = useState("");
  const [result, setResult] = useState<ActivityEntry | null>(null);
  const { vault, mints, books } = view;
  const { unit, share } = figures(view);
  const slot = vault.assets[index];
  const symbol = labelFor(mints[index], index);
  const native = slot?.mint.equals(NATIVE_MINT) ?? false;
  const balance = spendable(holdings, view, index);
  const amount = readAmount(text, slot?.decimals ?? 0);
  const lent = vault.positions.length > 0;
  const blind = lent && books === null;

  const preview = useMemo(() => {
    if (!slot || amount.value === null || blind) return null;
    // 예치 명령은 랜딩처 지금 교환비로 NAV를 올림해 지분을 잰다(sync_all). 포지션이 없으면 빈 목록.
    const rates = books ? liveRates(vault, books) : [];
    const value = assetValue(amount.value, slot.price, slot.decimals, false);
    const out = expectedShares(vault, value, rates);
    const weight = weightAfterDeposit(vault, index, amount.value, rates);
    return {
      value,
      out,
      weight,
      overWeight: slot.maxWeightBps < 10_000 && weight > slot.maxWeightBps,
      overCap: slot.balance + amount.value > slot.depositCap,
      overBalance: balance !== null && amount.value > balance,
    };
  }, [slot, amount.value, vault, books, blind, index, balance]);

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
      return { signatures: [signature], detail: `받은 ${share} ${prettyUnits(after.staple - before.staple, SHARE_DECIMALS, 2)}` };
    });
    setResult(entry);
    if (entry.status === "done") setText("");
  };

  const working = busy?.endsWith(" 예치") ?? false;

  return (
    <form className="form" onSubmit={submit} noValidate>
      <AssetPicker view={view} value={index} onChange={(next) => { setIndex(next); setText(""); }} name="deposit-asset" legend="넣을 자산" />
      <div className="field">
        <div className="field__top">
          <span className="field__label">
            <label htmlFor="deposit-amount">넣을 수량</label>
            <Info>
              {native
                ? `지갑의 SOL을 같은 트랜잭션에서 wSOL로 감싸 넣는다. 넣은 가치만큼 ${share}을 받는다.`
                : `자산을 넣으면 넣은 가치만큼 ${share}을 받는다.`}
            </Info>
          </span>
          {balance !== null && (
            <button type="button" className="chip" onClick={() => setText(formatUnits(balance, slot.decimals))}>
              지갑 {prettyUnits(balance, slot.decimals, 0)} {native ? "SOL" : symbol}
            </button>
          )}
        </div>
        <div className="input-unit">
          <input
            id="deposit-amount"
            placeholder="0"
            name="amount"
            className="input"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={Boolean(amount.error)}
            aria-describedby="deposit-help"
            onChange={(event) => setText(event.target.value)}
          />
          <span className="input-unit__unit">{symbol}</span>
        </div>
        <p id="deposit-help" className="field-help" aria-live="polite">
          {amount.error}
        </p>
      </div>

      <div className="receive" aria-live="polite">
        <p className="receive__label">받을 {share}</p>
        <p className="receive__value">
          <span className={preview && preview.out > 0n ? "receive__figure num" : "receive__figure receive__figure--empty num"}>{prettyUnits(preview && preview.out > 0n ? preview.out : 0n, SHARE_DECIMALS, 2)}</span>
          <span className="unit">{share}</span>
        </p>
      </div>

      <dl className="preview">
        <div>
          <dt>예치 가치</dt>
          <dd className="num" title={`${usd(preview?.value ?? 0n)} ${unit}`}>{money(preview?.value ?? 0n)} {unit}</dd>
        </div>
        <div>
          <dt>예치 뒤 {symbol} 비중</dt>
          <dd className={preview?.overWeight ? "num warn" : "num"}>
            {preview ? `${(preview.weight / 100).toFixed(1)}%` : "0.0%"}{" "}
            <span className="muted">한도 {slot.maxWeightBps / 100}%</span>
          </dd>
        </div>
      </dl>
      {vault.totalShares === 0n && <p className="hint">첫 예치는 1 {unit}당 1 {share}이고, 0.001 {share}은 금고에 잠근다.</p>}
      {lent && !blind && <p className="hint">넣은 자산은 버퍼에 들어간다. 랜딩처로 보내는 일은 배분 담당이 따로 한다.</p>}
      {blind && <p className="notice">랜딩처 장부를 읽지 못해 받을 양을 계산할 수 없다. 잠시 뒤 다시 읽는다.</p>}
      {preview?.overWeight && (
        <p className="notice">이 예치는 비중 한도를 넘어 프로그램이 거절한다. 보내 보면 거절 사유가 그대로 나온다.</p>
      )}
      {preview?.overCap && <p className="notice">이 예치는 자산별 예치 한도를 넘어 프로그램이 거절한다.</p>}
      {preview?.overBalance && (
        <p className="notice">
          {native ? "지갑 SOL보다 많다. 시작 안내 1단계에서 SOL을 받는다." : "지갑 잔액보다 많다. 시작 안내 1단계에서 모의 토큰을 받는다."}
        </p>
      )}
      {!slot.depositsEnabled && <p className="notice">관리자가 이 자산의 예치를 껐다.</p>}

      <button type="submit" className="btn btn--primary btn--block btn--large" disabled={!wallet || amount.value === null || blind || Boolean(busy)} aria-busy={working}>
        {working && <Spinner />}
        {wallet ? "예치하기" : "지갑을 먼저 연결한다"}
      </button>
      <Outcome entry={result} />
    </form>
  );
}

/** in-kind로 받을 수 있는 cToken mint(바스켓의 cToken형 포지션). 지갑 잔액을 함께 읽는 데 쓴다. */
export function receiptInfos(view: VaultView): { info: MintInfo; label: string; decimals: number; position: number }[] {
  const { vault, mints, books } = view;
  if (!books) return [];
  return vault.positions.flatMap((position, index) => {
    if (vault.venues[position.venueIndex].kind !== "ctoken") return [];
    return [
      {
        info: { mint: books[index].receiptMint, programId: TOKEN_PROGRAM_ID, mintAuthority: null },
        label: `${vault.venues[position.venueIndex].label} cToken (${labelFor(mints[position.assetIndex], position.assetIndex)})`,
        decimals: vault.assets[position.assetIndex].decimals,
        position: index,
      },
    ];
  });
}

/** 자산 하나가 어디서 나오는지: 버퍼, 랜딩처 출금, 영수증. 금액은 그 자산의 최소 단위. */
function Route({ view, plan, asset }: { view: VaultView; plan: RedeemPlan; asset: number }) {
  const { vault } = view;
  const decimals = vault.assets[asset].decimals;
  const legs = plan.legs.filter((leg) => vault.positions[leg.position].assetIndex === asset);
  const withdrawn = legs.filter((leg) => leg.withdrawAmount > 0n);
  const inKind = legs.filter((leg) => leg.inKindUnits > 0n);
  const amount = (value: bigint) => prettyUnits(value, decimals, 2);
  const venue = (position: number) => vault.venues[vault.positions[position].venueIndex].label;
  if (withdrawn.length === 0 && inKind.length === 0) {
    return <p className="route">{plan.cash[asset] > 0n ? "버퍼에서" : "받을 몫 없음"}</p>;
  }
  return (
    <p className="route">
      <span className="tag tag--muted">버퍼</span> {amount(plan.fromBuffer[asset])}
      {withdrawn.map((leg) => (
        <span key={`w${leg.position}`}>
          {" + "}
          <span className="tag">{venue(leg.position)}에서 꺼냄</span> {amount(leg.withdrawAmount)}
        </span>
      ))}
      {inKind.map((leg) => (
        <span key={`k${leg.position}`}>
          {" + "}
          <span className="tag tag--warn">{venue(leg.position)} 영수증</span> {amount(leg.inKindWorth)}어치
        </span>
      ))}
    </p>
  );
}

function RedeemForm({ view, program, holdings, wallet, run, busy }: Props) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ActivityEntry | null>(null);
  const { vault, mints, books } = view;
  const { price, unit, share } = figures(view);
  const balance = holdings?.staple ?? null;
  const amount = readAmount(text, SHARE_DECIMALS);
  const lent = vault.positions.length > 0;
  const receipts = receiptInfos(view);

  // 프로그램의 redeem.rs와 같은 계산. 포지션이 없는 금고는 버퍼 경로 식과 같은 값이 나온다.
  const plan = useMemo(
    () => (amount.value !== null && books ? planRedeem(vault, books, amount.value, Math.floor(Date.now() / 1000)) : null),
    [vault, books, amount.value],
  );
  const most = useMemo(() => {
    if (!lent || !books || balance === null || balance === 0n) return null;
    const upTo = balance < vault.totalShares ? balance : vault.totalShares;
    return maxRedeemable(vault, books, upTo, Math.floor(Date.now() / 1000));
  }, [lent, vault, books, balance]);
  const ready = plan !== null && plan.block === null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!plan || plan.block || !books) return;
    const label = `${prettyUnits(plan.shares, SHARE_DECIMALS, 0)} ${share} 상환`;
    const connection = program.provider.connection;
    const tracked = [...mints, ...receipts.map((entry) => entry.info)];
    const entry = await run(label, async () => {
      const before = await fetchHoldings(connection, wallet!, tracked, null);
      const signature = lent
        ? await redeemBasket(program, vault, mints, books, plan, await basketTable(program, vault, books))
        : await redeem(program, vault, mints, plan.shares, minimumsOf(plan));
      const after = await fetchHoldings(connection, wallet!, tracked, null);
      const received = vault.assets
        .map((slot, i) => `${prettyUnits(after.assets[i] - before.assets[i], slot.decimals, 2)} ${labelFor(mints[i], i)}`)
        .concat(
          receipts
            .map((entry, i) => ({ entry, delta: after.assets[mints.length + i] - before.assets[mints.length + i] }))
            .filter(({ delta }) => delta > 0n)
            .map(({ entry, delta }) => `${prettyUnits(delta, entry.decimals, 2)} ${entry.label}`),
        )
        .join(" + ");
      return { signatures: [signature], detail: `받은 자산 ${received}` };
    });
    setResult(entry);
    if (entry.status === "done") setText("");
  };

  const working = busy?.endsWith(" 상환") ?? false;
  const inKindLegs = ready ? plan.legs.filter((leg) => leg.inKindUnits > 0n) : [];
  const withdrawLegs = ready ? plan.legs.filter((leg) => leg.withdrawAmount > 0n) : [];
  const venueOf = (position: number) => vault.venues[vault.positions[position].venueIndex];
  const assetOf = (position: number) => vault.positions[position].assetIndex;
  const symbolOf = (asset: number) => labelFor(mints[asset], asset);
  const pretty = (value: bigint, asset: number) => prettyUnits(value, vault.assets[asset].decimals, 2);
  const short = plan?.block?.code === "InsufficientLiquidity" ? plan.block : null;

  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="field">
        <div className="field__top">
          <span className="field__label">
            <label htmlFor="redeem-amount">돌려줄 {share}</label>
            <Info>
              {lent
                ? `${share}을 돌려주면(소각) 자산마다 내 지분만큼 받는다. 먼저 버퍼에서 나가고, 모자라면 랜딩처에서 꺼내거나 그 처의 영수증 토큰으로 받는다.`
                : `${share}을 돌려주면(소각) 금고의 모든 자산을 내 지분만큼 그대로 받는다. 상환은 가격을 쓰지 않는다.`}
            </Info>
          </span>
          <span className="field__chips">
            {balance !== null && (
              <button type="button" className="chip" onClick={() => setText(formatUnits(balance, SHARE_DECIMALS))}>
                보유 {prettyUnits(balance, SHARE_DECIMALS, 2)}
              </button>
            )}
            {most !== null && balance !== null && most < balance && (
              <button type="button" className="chip" onClick={() => setText(formatUnits(most, SHARE_DECIMALS))}>
                지금 최대 {prettyUnits(most, SHARE_DECIMALS, 2)}
              </button>
            )}
          </span>
        </div>
        <div className="input-unit">
          <input
            id="redeem-amount"
            placeholder="0"
            name="shares"
            className="input"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            aria-invalid={Boolean(amount.error)}
            aria-describedby="redeem-help"
            onChange={(event) => setText(event.target.value)}
          />
          <span className="input-unit__unit">{share}</span>
        </div>
        <p id="redeem-help" className="field-help" aria-live="polite">
          {amount.error}
        </p>
      </div>

      <div className="receive" aria-live="polite">
        <p className="receive__label">받을 자산</p>
        <ul className="receive__list">
          {vault.assets.map((slot, index) => (
            <li key={slot.mint.toBase58()} className="receive__item">
              <p className="receive__value">
                <span className={ready ? "receive__figure num" : "receive__figure receive__figure--empty num"}>{prettyUnits(ready ? plan.cash[index] : 0n, slot.decimals, 2)}</span>
                <span className="unit">{symbolOf(index)}</span>
              </p>
              {ready && lent && <Route view={view} plan={plan} asset={index} />}
            </li>
          ))}
          {inKindLegs.map((leg) => (
            <li key={`r${leg.position}`} className="receive__item">
              <p className="receive__value">
                <span className="receive__figure num">{pretty(leg.inKindUnits, assetOf(leg.position))}</span>
                <span className="unit">{venueOf(leg.position).label} cToken</span>
              </p>
              <p className="route">
                <span className="tag tag--warn">영수증</span> 지금 {pretty(leg.inKindWorth, assetOf(leg.position))} {symbolOf(assetOf(leg.position))}어치
              </p>
            </li>
          ))}
        </ul>
      </div>

      {withdrawLegs.length > 0 && (
        <div className="callout">
          <p className="callout__title">버퍼가 모자라 랜딩처에서 꺼내 보낸다</p>
          {withdrawLegs.map((leg) => {
            const asset = assetOf(leg.position);
            return (
              <p key={leg.position}>
                금고 버퍼의 {symbolOf(asset)} {pretty(plan!.fromBuffer[asset], asset)}로는 모자라, 같은 트랜잭션에서 {venueOf(leg.position).label}에서{" "}
                {pretty(leg.withdrawAmount, asset)}을 꺼내 함께 보낸다.
                {leg.withdrawCost > 0n && ` 랜딩처 반올림 비용 ${pretty(leg.withdrawCost, asset)}은 내 몫에서 빠진다.`}
              </p>
            );
          })}
        </div>
      )}
      {inKindLegs.length > 0 && (
        <div className="callout callout--warn">
          {inKindLegs.map((leg) => {
            const asset = assetOf(leg.position);
            const venue = venueOf(leg.position).label;
            return (
              <div key={leg.position} className="callout__block">
                <p className="callout__title">{venue} 사용률 100%: 일부를 영수증 토큰으로 받는다</p>
                <p>
                  {venue}에 빌려준 {symbolOf(asset)}가 모두 대출 중이라 지금 꺼낼 수 없다. 그 몫을 {venue} cToken{" "}
                  {pretty(leg.inKindUnits, asset)}개(지금 {pretty(leg.inKindWorth, asset)} {symbolOf(asset)}어치)로 받는다. 대출이 갚아지면{" "}
                  {venue}에서 {symbolOf(asset)}로 바꿀 수 있다.
                </p>
              </div>
            );
          })}
        </div>
      )}
      {short && (
        <p className="notice">
          지금은 이만큼 상환할 수 없다. 버퍼와 랜딩처 출금, 영수증을 다 써도 {symbolOf(short.asset)} 몫이{" "}
          {pretty(short.short, short.asset)} 모자란다.
          {vault.positions.some((position) => position.assetIndex === short.asset && vault.venues[position.venueIndex].kind === "shares") &&
            " 몫형 랜딩처는 영수증을 넘길 수 없다."}
          {most !== null && most > 0n && ` 지금은 ${prettyUnits(most, SHARE_DECIMALS, 2)} ${share}까지 된다.`}
        </p>
      )}
      {plan?.block?.code === "VenueRateFell" && (
        <p className="notice">
          {venueOf(plan.block.position).label}의 교환비가 지금까지 본 최고값보다 낮다. 관리자가 손실을 반영할 때까지 이 처에서 꺼낼 수
          없다. 버퍼로 낼 수 있는 만큼으로 줄인다.
        </p>
      )}
      {plan?.block?.code === "TooManyShares" && <p className="notice">발행된 {share} 전체보다 많다.</p>}
      {plan?.block?.code === "NothingToRedeem" && <p className="notice">수량이 너무 작아 어느 자산도 1단위가 되지 않는다.</p>}
      {lent && books === null && <p className="notice">랜딩처 장부를 읽지 못해 받을 양을 계산할 수 없다. 잠시 뒤 다시 읽는다.</p>}

      <dl className="preview">
        <div>
          <dt>지금 가격으로 환산</dt>
          <dd className="num" title={`${usd(((amount.value ?? 0n) * price) / 10n ** BigInt(SHARE_DECIMALS))} ${unit}`}>
            {money(((amount.value ?? 0n) * price) / 10n ** BigInt(SHARE_DECIMALS))} {unit}
          </dd>
        </div>
      </dl>
      {balance !== null && amount.value !== null && amount.value > balance && (
        <p className="notice">보유한 {share}보다 많다.</p>
      )}

      <button type="submit" className="btn btn--primary btn--block btn--large" disabled={!wallet || !ready || Boolean(busy)} aria-busy={working}>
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

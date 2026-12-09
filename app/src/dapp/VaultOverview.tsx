import type { ReactNode } from "react";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import {
  assetValue,
  holdingOf,
  navOf,
  prettyUnits,
  priceUsd,
  shareName,
  sharePrice,
  shares,
  unitOf,
  usd,
  venueValue,
  weightBps,
} from "../lib/staple";
import { money } from "./format";
import type { VaultView } from "./hooks";
import { labelFor } from "./labels";
import { Address, Info } from "./ui";

function ago(seconds: number): string {
  if (seconds < 60) return "방금";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}분 전`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}시간 전`;
  return `${Math.floor(seconds / 86_400)}일 전`;
}

function duration(secs: number): string {
  if (secs % 86_400 === 0) return `${secs / 86_400}일`;
  if (secs % 3600 === 0) return `${secs / 3600}시간`;
  if (secs % 60 === 0) return `${secs / 60}분`;
  return `${secs}초`;
}

export const percent = (bps: number) => `${(bps / 100).toFixed(1)}%`;

/** 화면이 같이 쓰는 금고 숫자. NAV와 가격은 nav 시뮬레이션 값, 없으면 같은 식의 클라이언트 계산. */
export function figures(view: VaultView) {
  const { vault, nav } = view;
  const navUsd = nav?.navUsd ?? navOf(vault, false);
  const price = nav?.sharePriceUsd ?? sharePrice(navUsd, vault.totalShares);
  const values = vault.assets.map((slot, index) => assetValue(holdingOf(vault, index), slot.price, slot.decimals));
  const deployed = nav?.deployedUsd ?? vault.venues.reduce((sum, _, index) => sum + venueValue(vault, index), 0n);
  return { navUsd, price, values, deployed, unit: unitOf(vault), share: shareName(vault) };
}

/** 바스켓마다 한 줄 설명. 시연 금고는 자산 목록. */
function lead(view: VaultView): string {
  const { vault, mints } = view;
  const labels = mints.map((info, index) => labelFor(info, index));
  const symbols = labels.join(", ");
  if (vault.name === "staple-usd") return `달러 스테이블 ${vault.assets.length}종(${symbols})을 담고 랜딩처 ${vault.venues.length}곳에 나눠 빌려준다.`;
  if (vault.name === "staple-sol") return `SOL(${labels[0]})과 LST ${labels.length - 1}종(${labels.slice(1).join(", ")})을 SOL 단위로 담는다.`;
  return `자산 ${vault.assets.length}개(${symbols})를 담고 ${shareName(vault)}을 발행한다.`;
}

/** 금고 첫 카드: 큰 숫자 하나(NAV)와 지분 토큰 1개 가격. */
export function VaultSummary({ view }: { view: VaultView }) {
  const { vault } = view;
  const { navUsd, price, unit, share } = figures(view);
  const basket = vault.name !== "STAPLE";

  return (
    <section className="card summary" aria-labelledby="vault-title">
      <header className="summary__head">
        <h2 id="vault-title" className="summary__title">
          {basket ? vault.name : "시연 금고"}
        </h2>
        <p className="summary__assets">{lead(view)}</p>
      </header>

      <div className="summary__figure" aria-live="polite">
        <p className="label">
          금고 전체 가치 (NAV)
          <Info>
            {vault.positions.length > 0
              ? "금고 버퍼와 랜딩처에 빌려준 몫을 지금 가격과 교환비로 모두 더한 값"
              : `금고에 든 자산을 지금 가격(${unit} 기준)으로 모두 더한 값`}
          </Info>
        </p>
        <p className="hero-figure">
          <span className="hero-figure__value num" title={`${usd(navUsd)} ${unit}`}>
            {money(navUsd)}
          </span>
          <span className="hero-figure__unit">{unit}</span>
        </p>
      </div>

      <div className="summary__stat">
        <p className="label">
          {share} 1개 가격
          <Info>
            NAV를 발행된 {share} 수로 나눈 값. 예치와 상환의 기준. 정확한 값은 {prettyUnits(price, 6, 6)} {unit}
          </Info>
        </p>
        <p className="stat-figure">
          <span className="num" title={`${prettyUnits(price, 6, 6)} ${unit}`}>
            {money(price)}
          </span>
          <span className="stat-figure__unit">{unit}</span>
        </p>
      </div>
    </section>
  );
}

/** 금고 아래 카드들: 자산 구성, (바스켓이면 랜딩처 배분), 자산별 장부와 금고 정보. */
export function VaultDetails({ view, now, venues }: { view: VaultView; now: number; venues?: ReactNode }) {
  const { vault, mints, nav } = view;
  const { navUsd, values, unit, share } = figures(view);
  const chainNow = nav?.timestamp ?? now;
  const lent = vault.positions.length > 0;
  const weights = values.map((value) => weightBps(value, navUsd));
  const pricesStale = vault.assets.some(
    (slot, index) => holdingOf(vault, index) > 0n && chainNow - slot.priceUpdatedAt > vault.maxPriceAgeSecs,
  );

  return (
    <div className="details">
      <section className="card mix" aria-labelledby="mix-title">
        <h3 id="mix-title" className="card__title">
          자산 구성
          {lent && <Info>랜딩처에 빌려준 몫까지 더한 자산별 보유량 × 가격의 비중</Info>}
        </h3>
        <ul className="mix__legend">
          {vault.assets.map((slot, index) => (
            <li key={slot.mint.toBase58()} className="mix__item">
              <span className="mix__symbol">
                <span className={`mix__key mix__part--${index % 4}`} aria-hidden="true" />
                {labelFor(mints[index], index)}
              </span>
              <span className="mix__weight num">{percent(weights[index])}</span>
            </li>
          ))}
        </ul>
        <div className="mix__bar" role="img" aria-label={vault.assets.map((_, index) => `${labelFor(mints[index], index)} ${percent(weights[index])}`).join(", ")}>
          {vault.assets.map((slot, index) => (
            <span key={slot.mint.toBase58()} className={`mix__part mix__part--${index % 4}`} style={{ flexGrow: weights[index] }} />
          ))}
        </div>
      </section>

      {venues}

      <section className="card ledger" aria-labelledby="ledger-title">
        <div className="card__head">
          <h3 id="ledger-title" className="card__title">
            자산별 장부
            <Info>
              {lent
                ? "자산마다 금고에 남긴 버퍼와 랜딩처에 빌려준 몫, 가격, 비중과 한도"
                : "금고가 인정한 수량, 가격, 비중과 한도"}
            </Info>
          </h3>
          <p className="ledger__total">
            <span className="label">
              발행된 {share} (지분 총량)
              <Info align="end">{share} 1개가 금고 지분 한 몫이다. 예치하면 늘고 상환하면 준다</Info>
            </span>
            <span className="ledger__total-value num">
              {shares(vault.totalShares)} <span className="unit">{share}</span>
            </span>
          </p>
        </div>

        <ul className="slots">
          {vault.assets.map((slot, index) => {
            const info = mints[index];
            const value = values[index];
            const weight = weights[index];
            const cap = slot.maxWeightBps;
            const over = weight > cap;
            const age = Math.max(0, chainNow - slot.priceUpdatedAt);
            const priceStale = age > vault.maxPriceAgeSecs;
            const holding = holdingOf(vault, index);
            const out = holding - slot.balance;
            const bufferShare = holding > 0n ? weightBps(slot.balance, holding) : 10_000;
            const short = lent && out > 0n && bufferShare < vault.bufferBps;
            const positions = vault.positions.filter((position) => position.assetIndex === index && !position.impaired);
            return (
              <li key={slot.mint.toBase58()} className="slot">
                <div className="slot__top">
                  <div className="slot__name">
                    <span className="asset">
                      <span className="asset__symbol">{labelFor(info, index)}</span>
                      {slot.isRwa && <span className="tag">RWA</span>}
                      {!slot.depositsEnabled && <span className="tag tag--muted">예치 중지</span>}
                    </span>
                    <span className="asset__meta">
                      <Address value={slot.mint} size={4} label="mint" />
                      <span>{info?.programId.equals(TOKEN_2022_PROGRAM_ID) ? "Token-2022" : "SPL Token"}</span>
                    </span>
                  </div>
                  <div className="slot__value">
                    <span className="slot__usd num" title={`${usd(value)} ${unit}`}>
                      {money(value)} <span className="unit">{unit}</span>
                    </span>
                    <span className={over ? "slot__weight stale" : "slot__weight"}>
                      비중 {percent(weight)}, 한도 {cap / 100}%
                    </span>
                  </div>
                </div>
                <div className="weight__track" aria-hidden="true">
                  <span
                    className={over ? "weight__fill weight__fill--over" : "weight__fill"}
                    style={{ transform: `scaleX(${Math.min(weight, 10_000) / 10_000})` }}
                  />
                  <span className="weight__cap" style={{ left: `${cap / 100}%` }} />
                </div>
                {lent ? (
                  <dl className="slot__facts slot__facts--3">
                    <div>
                      <dt>버퍼 (금고 보관)</dt>
                      <dd className="num" title={prettyUnits(slot.balance, slot.decimals, 2)}>
                        {money(slot.balance, slot.decimals)}
                        <span className={short ? "slot__sub stale" : "slot__sub"}>
                          {out > 0n ? `보유량의 ${percent(bufferShare)}${short ? `, 목표 ${vault.bufferBps / 100}% 미만` : ""}` : "전부 버퍼"}
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt>랜딩처에 빌려줌</dt>
                      <dd className="num" title={prettyUnits(out, slot.decimals, 2)}>
                        {money(out, slot.decimals)}
                        <span className="slot__sub">
                          {positions.length > 0 ? positions.map((position) => vault.venues[position.venueIndex].label).join(", ") : "없음"}
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt>가격 ({unit})</dt>
                      <dd className="num">
                        {priceUsd(slot.price)}
                        <span className={priceStale ? "slot__sub stale" : "slot__sub"}>
                          {priceStale ? `${ago(age)} 갱신, 만료` : `${ago(age)} 갱신`}
                        </span>
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <dl className="slot__facts">
                    <div>
                      <dt>금고 수량</dt>
                      <dd className="num">
                        {prettyUnits(slot.balance, slot.decimals, 2)}
                        <span className="slot__sub">한도 {prettyUnits(slot.depositCap, slot.decimals, 0)}</span>
                      </dd>
                    </div>
                    <div>
                      <dt>가격 ({unit})</dt>
                      <dd className="num">
                        {priceUsd(slot.price)}
                        <span className={priceStale ? "slot__sub stale" : "slot__sub"}>
                          {priceStale ? `${ago(age)} 갱신, 만료` : `${ago(age)} 갱신`}
                        </span>
                      </dd>
                    </div>
                  </dl>
                )}
              </li>
            );
          })}
        </ul>

        <p className="nav-source">
          {nav
            ? lent
              ? "숫자는 프로그램의 nav 명령을 시뮬레이션해서 읽었다. (버퍼 + 랜딩처 몫 × 장부 교환비) × 저장된 가격의 합, 내림."
              : "숫자는 프로그램의 nav 명령을 시뮬레이션해서 읽었다. 장부 수량 × 저장된 가격의 합, 내림."
            : "nav 시뮬레이션을 읽지 못해 금고 계정으로 같은 식을 계산했다."}
          {pricesStale && <strong className="stale"> 오래된 가격이 있어 예치가 막힌다. 상환은 된다.</strong>}
          {!pricesStale && nav?.stale && lent && " 교환비 동기화가 오래됐다. 예치와 상환이 그 자리에서 다시 읽는다."}
        </p>

        <dl className="meta" aria-label="금고 정보">
          <div>
            <dt>금고 주소</dt>
            <dd>
              <Address value={vault.address} label="금고 주소" />
            </dd>
          </div>
          <div>
            <dt>관리자</dt>
            <dd>
              <Address value={vault.admin} label="관리자 주소" />
            </dd>
          </div>
          <div>
            <dt>{share} mint</dt>
            <dd>
              <Address value={vault.shareMint} label={`${share} mint 주소`} />
            </dd>
          </div>
          <div>
            <dt>가격 유효 시간</dt>
            <dd>{duration(vault.maxPriceAgeSecs)}</dd>
          </div>
          {lent && (
            <>
              <div>
                <dt>버퍼 목표</dt>
                <dd>자산마다 {vault.bufferBps / 100}% 이상</dd>
              </div>
              <div>
                <dt>배분 담당</dt>
                <dd>
                  <Address value={vault.allocator} label="배분 담당 주소" />
                </dd>
              </div>
            </>
          )}
        </dl>
      </section>
    </div>
  );
}

import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { assetValue, navOf, prettyUnits, priceUsd, sharePrice, shares, usd } from "../lib/staple";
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

function figures(view: VaultView) {
  const { vault, nav } = view;
  const navUsd = nav?.navUsd ?? navOf(vault, false);
  const price = nav?.sharePriceUsd ?? sharePrice(navUsd, vault.totalShares);
  return { navUsd, price };
}

/** 금고 첫 카드: 큰 숫자 하나(NAV)와 STAPLE 1개 가격. */
export function VaultSummary({ view }: { view: VaultView }) {
  const { vault, mints } = view;
  const { navUsd, price } = figures(view);

  return (
    <section className="card summary" aria-labelledby="vault-title">
      <header className="summary__head">
        <h2 id="vault-title" className="summary__title">
          시연 금고
        </h2>
        <p className="summary__assets">
          자산 {vault.assets.length}개({mints.map((info, index) => labelFor(info, index)).join(", ")})를 담고 STAPLE을 발행한다.
        </p>
      </header>

      <div className="summary__figure" aria-live="polite">
        <p className="label">
          금고 전체 가치 (NAV)
          <Info>금고에 든 자산을 지금 가격으로 모두 더한 값</Info>
        </p>
        <p className="hero-figure">
          <span className="hero-figure__value num" title={`${usd(navUsd)} USD`}>
            {money(navUsd)}
          </span>
          <span className="hero-figure__unit">USD</span>
        </p>
      </div>

      <div className="summary__stat">
        <p className="label">
          STAPLE 1개 가격
          <Info>
            NAV를 발행된 STAPLE 수로 나눈 값. 예치와 상환의 기준. 정확한 값은 {prettyUnits(price, 6, 6)} USD
          </Info>
        </p>
        <p className="stat-figure">
          <span className="num" title={`${prettyUnits(price, 6, 6)} USD`}>
            {money(price)}
          </span>
          <span className="stat-figure__unit">USD</span>
        </p>
      </div>
    </section>
  );
}

/** 금고 아래 카드들: 자산 구성, 자산별 장부, 계산 근거와 금고 정보. */
export function VaultDetails({ view, now }: { view: VaultView; now: number }) {
  const { vault, mints, nav } = view;
  const { navUsd } = figures(view);
  const chainNow = nav?.timestamp ?? now;
  const stale = nav?.stale ?? false;

  const weights = vault.assets.map((slot) => {
    const value = assetValue(slot.balance, slot.price, slot.decimals, false);
    return navUsd > 0n ? Number((value * 10_000n) / navUsd) : 0;
  });

  return (
    <div className="details">
      <section className="card mix" aria-labelledby="mix-title">
        <h3 id="mix-title" className="card__title">
          자산 구성
        </h3>
        <ul className="mix__legend">
          {vault.assets.map((slot, index) => (
            <li key={slot.mint.toBase58()} className="mix__item">
              <span className="mix__symbol">
                <span className={`mix__key mix__part--${index % 4}`} aria-hidden="true" />
                {labelFor(mints[index], index)}
              </span>
              <span className="mix__weight num">{(weights[index] / 100).toFixed(1)}%</span>
            </li>
          ))}
        </ul>
        <div className="mix__bar" role="img" aria-label={vault.assets.map((_, index) => `${labelFor(mints[index], index)} ${(weights[index] / 100).toFixed(1)}%`).join(", ")}>
          {vault.assets.map((slot, index) => (
            <span key={slot.mint.toBase58()} className={`mix__part mix__part--${index % 4}`} style={{ flexGrow: weights[index] }} />
          ))}
        </div>
      </section>

      <section className="card ledger" aria-labelledby="ledger-title">
        <div className="card__head">
          <h3 id="ledger-title" className="card__title">
            자산별 장부
            <Info>금고가 인정한 수량, 가격, 비중과 한도</Info>
          </h3>
          <p className="ledger__total">
            <span className="label">
              발행된 STAPLE (지분 총량)
              <Info align="end">STAPLE 1개가 금고 지분 한 몫이다. 예치하면 늘고 상환하면 준다</Info>
            </span>
            <span className="ledger__total-value num">
              {shares(vault.totalShares)} <span className="unit">STAPLE</span>
            </span>
          </p>
        </div>

        <ul className="slots">
          {vault.assets.map((slot, index) => {
            const info = mints[index];
            const value = assetValue(slot.balance, slot.price, slot.decimals, false);
            const weight = weights[index];
            const cap = slot.maxWeightBps;
            const over = weight > cap;
            const age = Math.max(0, chainNow - slot.priceUpdatedAt);
            const priceStale = age > vault.maxPriceAgeSecs;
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
                    <span className="slot__usd num" title={`${usd(value)} USD`}>
                      {money(value)} <span className="unit">USD</span>
                    </span>
                    <span className={over ? "slot__weight stale" : "slot__weight"}>
                      비중 {(weight / 100).toFixed(1)}%, 한도 {cap / 100}%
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
                <dl className="slot__facts">
                  <div>
                    <dt>금고 수량</dt>
                    <dd className="num">
                      {prettyUnits(slot.balance, slot.decimals, 2)}
                      <span className="slot__sub">한도 {prettyUnits(slot.depositCap, slot.decimals, 0)}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>가격 (USD)</dt>
                    <dd className="num">
                      {priceUsd(slot.price)}
                      <span className={priceStale ? "slot__sub stale" : "slot__sub"}>
                        {priceStale ? `${ago(age)} 갱신, 만료` : `${ago(age)} 갱신`}
                      </span>
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>

        <p className="nav-source">
          {nav
            ? "숫자는 프로그램의 nav 명령을 시뮬레이션해서 읽었다. 장부 수량 × 저장된 가격의 합, 내림."
            : "nav 시뮬레이션을 읽지 못해 금고 계정으로 같은 식을 계산했다."}
          {stale && <strong className="stale"> 오래된 가격이 있어 예치가 막힌다. 상환은 된다.</strong>}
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
            <dt>STAPLE mint</dt>
            <dd>
              <Address value={vault.shareMint} label="STAPLE mint 주소" />
            </dd>
          </div>
          <div>
            <dt>가격 유효 시간</dt>
            <dd>{duration(vault.maxPriceAgeSecs)}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

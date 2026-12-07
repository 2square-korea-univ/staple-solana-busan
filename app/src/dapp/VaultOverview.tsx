import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { assetValue, navOf, prettyUnits, priceUsd, sharePrice, shares, usd } from "../lib/staple";
import type { VaultView } from "./hooks";
import { labelFor } from "./labels";
import { Address } from "./ui";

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

export function VaultOverview({ view, now }: { view: VaultView; now: number }) {
  const { vault, mints, nav } = view;
  const navUsd = nav?.navUsd ?? navOf(vault, false);
  const price = nav?.sharePriceUsd ?? sharePrice(navUsd, vault.totalShares);
  const chainNow = nav?.timestamp ?? now;
  const stale = nav?.stale ?? false;

  return (
    <section className="vault" aria-labelledby="vault-title">
      <header className="vault__head">
        <div>
          <h1 id="vault-title" className="vault__title">
            금고
          </h1>
          <dl className="meta">
            <div>
              <dt>주소</dt>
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
              <dd className="mono">{duration(vault.maxPriceAgeSecs)}</dd>
            </div>
          </dl>
        </div>
      </header>

      <div className="nav-figures" aria-live="polite">
        <div className="figure-block figure-block--lead">
          <p className="figure-block__label">NAV</p>
          <p className="figure-block__value">
            <span className="figure num">{usd(navUsd)}</span>
            <span className="unit">USD</span>
          </p>
        </div>
        <div className="figure-block">
          <p className="figure-block__label">STAPLE 1개</p>
          <p className="figure-block__value">
            <span className="figure figure--s num">{prettyUnits(price, 6, 6)}</span>
            <span className="unit">USD</span>
          </p>
        </div>
        <div className="figure-block">
          <p className="figure-block__label">지분 총량</p>
          <p className="figure-block__value">
            <span className="figure figure--s num">{shares(vault.totalShares)}</span>
            <span className="unit">STAPLE</span>
          </p>
        </div>
        <p className="nav-source">
          {nav
            ? "프로그램의 nav 명령을 시뮬레이션해서 읽은 값이다. 장부 수량 × 저장된 가격의 합, 내림."
            : "nav 시뮬레이션을 읽지 못해 금고 계정으로 같은 식을 계산했다."}
          {stale && <strong className="stale"> 오래된 가격이 있어 예치가 막힌다. 상환은 된다.</strong>}
        </p>
      </div>

      <div className="table-wrap">
        <table className="table slots">
          <caption className="visually-hidden">자산 슬롯: 금고가 장부로 인정한 수량과 가격</caption>
          <thead>
            <tr>
              <th scope="col">자산</th>
              <th scope="col" className="num">금고 수량</th>
              <th scope="col" className="num">가격 (USD)</th>
              <th scope="col">가치 (USD)와 비중</th>
            </tr>
          </thead>
          <tbody>
            {vault.assets.map((slot, index) => {
              const info = mints[index];
              const value = assetValue(slot.balance, slot.price, slot.decimals, false);
              const weight = navUsd > 0n ? Number((value * 10_000n) / navUsd) : 0;
              const cap = slot.maxWeightBps;
              const over = weight > cap;
              const age = Math.max(0, chainNow - slot.priceUpdatedAt);
              const priceStale = age > vault.maxPriceAgeSecs;
              return (
                <tr key={slot.mint.toBase58()}>
                  <th scope="row">
                    <span className="asset">
                      <span className="asset__symbol">{labelFor(info, index)}</span>
                      {slot.isRwa && <span className="tag">RWA</span>}
                      {!slot.depositsEnabled && <span className="tag tag--muted">예치 중지</span>}
                    </span>
                    <span className="asset__meta">
                      <Address value={slot.mint} size={4} label="mint" />
                      <span>{info?.programId.equals(TOKEN_2022_PROGRAM_ID) ? "Token-2022" : "SPL Token"}</span>
                    </span>
                  </th>
                  <td className="num">
                    <span className="mono">{prettyUnits(slot.balance, slot.decimals, 2)}</span>
                    <span className="cell-note">한도 {prettyUnits(slot.depositCap, slot.decimals, 0)}</span>
                  </td>
                  <td className="num">
                    <span className="mono">{priceUsd(slot.price)}</span>
                    <span className={priceStale ? "cell-note stale" : "cell-note"}>
                      {priceStale ? `${ago(age)} 갱신, 만료` : `${ago(age)} 갱신`}
                    </span>
                  </td>
                  <td className="weight-cell">
                    <span className="mono">{usd(value)}</span>
                    <div className="weight__track" aria-hidden="true">
                      <span
                        className={over ? "weight__fill weight__fill--over" : "weight__fill"}
                        style={{ transform: `scaleX(${Math.min(weight, 10_000) / 10_000})` }}
                      />
                      <span className="weight__cap" style={{ left: `${cap / 100}%` }} />
                    </div>
                    <span className={over ? "cell-note stale" : "cell-note"}>
                      비중 {(weight / 100).toFixed(1)}%, 한도 {cap / 100}%
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

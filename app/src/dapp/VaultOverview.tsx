import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { SHARE_DECIMALS, VALUE_DECIMALS, assetValue, navOf, prettyUnits, priceUsd, sharePrice } from "../lib/staple";
import { exact, fixed } from "./format";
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

export function VaultOverview({ view, now }: { view: VaultView; now: number }) {
  const { vault, mints, nav } = view;
  const navUsd = nav?.navUsd ?? navOf(vault, false);
  const price = nav?.sharePriceUsd ?? sharePrice(navUsd, vault.totalShares);
  const chainNow = nav?.timestamp ?? now;
  const stale = nav?.stale ?? false;

  const weights = vault.assets.map((slot) => {
    const value = assetValue(slot.balance, slot.price, slot.decimals, false);
    return navUsd > 0n ? Number((value * 10_000n) / navUsd) : 0;
  });

  const symbols = mints.map((info, index) => labelFor(info, index)).join(", ");
  const source = nav
    ? "숫자는 프로그램의 nav 명령을 시뮬레이션해서 읽었다. 장부 수량 × 저장된 가격의 합, 내림."
    : "nav 시뮬레이션을 읽지 못해 금고 계정으로 같은 식을 계산했다.";

  return (
    <>
      <section className="vault" aria-labelledby="vault-title">
        <header className="vault__head">
          <h2 id="vault-title" className="vault__title">
            시연 금고
          </h2>
          <Info label="시연 금고">
            자산 {vault.assets.length}개({symbols})를 담고 STAPLE을 발행한다.
          </Info>
        </header>

        <div className="nav-figures">
          <div className="figure-block figure-block--lead">
            <p className="figure-block__label">
              금고 전체 가치 (NAV)
              <Info label="금고 전체 가치">금고에 든 자산을 지금 가격으로 모두 더한 값</Info>
            </p>
            <p className="figure-block__value" aria-live="polite">
              <span className="figure num" title={`${exact(navUsd, VALUE_DECIMALS)} USD`}>
                {fixed(navUsd, VALUE_DECIMALS)}
              </span>
              <span className="unit">USD</span>
            </p>
          </div>
          <dl className="stats">
            <div className="stat">
              <dt className="stat__label">
                STAPLE 1개 가격
                <Info label="STAPLE 1개 가격">NAV를 발행된 STAPLE 수로 나눈 값. 예치와 상환의 기준</Info>
              </dt>
              <dd className="stat__value" aria-live="polite">
                <span className="num" title={`${exact(price, 6)} USD`}>
                  {fixed(price, 6, 4)}
                </span>
                <span className="unit">USD</span>
              </dd>
            </div>
            <div className="stat">
              <dt className="stat__label">
                발행된 STAPLE (지분 총량)
                <Info label="발행된 STAPLE" align="end">
                  STAPLE 1개가 금고 지분 한 몫이다. 예치하면 늘고 상환하면 준다
                </Info>
              </dt>
              <dd className="stat__value" aria-live="polite">
                <span className="num" title={`${exact(vault.totalShares, SHARE_DECIMALS)} STAPLE`}>
                  {fixed(vault.totalShares, SHARE_DECIMALS)}
                </span>
                <span className="unit">STAPLE</span>
              </dd>
            </div>
          </dl>
        </div>

        {stale && (
          <p className="notice notice--stale" role="status">
            오래된 가격이 있어 예치가 막힌다. 상환은 된다.
          </p>
        )}

        <div className="mix" aria-labelledby="mix-title">
          <h3 id="mix-title" className="mix__title">
            자산 구성
          </h3>
          <div
            className="mix__bar"
            role="img"
            aria-label={vault.assets.map((_, index) => `${labelFor(mints[index], index)} ${(weights[index] / 100).toFixed(1)}%`).join(", ")}
          >
            {vault.assets.map((slot, index) => (
              <span key={slot.mint.toBase58()} className={`mix__part mix__part--${index % 4}`} style={{ flexGrow: weights[index] }} />
            ))}
          </div>
          <ul className="mix__legend">
            {vault.assets.map((slot, index) => (
              <li key={slot.mint.toBase58()} className="mix__item">
                <span className={`mix__key mix__part--${index % 4}`} aria-hidden="true" />
                <span className="mix__symbol">{labelFor(mints[index], index)}</span>
                <span className="mix__weight num">{(weights[index] / 100).toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="ledger" aria-labelledby="ledger-title">
        <header className="ledger__head">
          <h2 id="ledger-title" className="ledger__title">
            자산별 장부
          </h2>
          <Info label="자산별 장부">금고가 인정한 수량, 가격, 비중과 한도</Info>
        </header>
        <div className="table-wrap">
          <table className="table slots">
            <caption className="visually-hidden">자산별 장부: 금고가 인정한 수량, 가격, 비중과 한도</caption>
            <thead>
              <tr>
                <th scope="col">자산</th>
                <th scope="col" className="num">
                  금고 수량
                </th>
                <th scope="col" className="num">
                  가격 (USD)
                </th>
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
                      <span className="cell-value" title={exact(slot.balance, slot.decimals)}>
                        {fixed(slot.balance, slot.decimals)}
                      </span>
                      <span className="cell-note">한도 {prettyUnits(slot.depositCap, slot.decimals, 0)}</span>
                    </td>
                    <td className="num">
                      <span className="cell-value">{priceUsd(slot.price)}</span>
                      <span className={priceStale ? "cell-note stale" : "cell-note"}>
                        {priceStale ? `${ago(age)} 갱신, 만료` : `${ago(age)} 갱신`}
                      </span>
                    </td>
                    <td className="weight-cell">
                      <span className="cell-value" title={`${exact(value, VALUE_DECIMALS)} USD`}>
                        {fixed(value, VALUE_DECIMALS)}
                      </span>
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

        <p className="nav-source">{source}</p>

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
            <dd className="num">{duration(vault.maxPriceAgeSecs)}</dd>
          </div>
        </dl>
      </section>
    </>
  );
}

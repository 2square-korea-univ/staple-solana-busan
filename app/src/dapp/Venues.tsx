import { useConnection } from "@solana/wallet-adapter-react";
import { IS_LOCAL } from "../lib/config";
import { setVenueUtilization, utilizationBps } from "../lib/baskets";
import { assetValue, prettyUnits, rateText, unitsValue, usd, venueValue, weightBps } from "../lib/staple";
import { basketKey } from "./Baskets";
import { money } from "./format";
import type { ActionResult, ActivityEntry, VaultView } from "./hooks";
import { labelFor } from "./labels";
import { Info, Spinner } from "./ui";
import { figures, percent } from "./VaultOverview";

type Run = (label: string, action: () => Promise<ActionResult>) => Promise<ActivityEntry>;

const KIND = { ctoken: "cToken형", shares: "몫형" } as const;

/**
 * 랜딩처 배분(바스켓만): 맨 위에 금고 버퍼, 그 아래 랜딩처마다 NAV 대비 비중 막대와 상한 선,
 * 그 처에 빌려준 몫과 지금 꺼낼 수 있는 유동성. 로컬 데모 키가 있으면 사용률을 바꾸는 단추를 둔다.
 */
export function VenueCard({ view, run, busy }: { view: VaultView; run: Run; busy: string | null }) {
  const { connection } = useConnection();
  const { vault, mints, books } = view;
  const { navUsd, deployed, unit } = figures(view);
  const operator = IS_LOCAL ? basketKey(vault.admin) : null;
  const buffer = vault.assets.reduce((sum, slot) => sum + assetValue(slot.balance, slot.price, slot.decimals), 0n);
  const bufferWeight = weightBps(buffer, navUsd);

  const toggle = (venueIndex: number, full: boolean) => {
    const label = `${vault.venues[venueIndex].label} ${full ? "사용률 100%로" : "유동성 되돌리기"}`;
    return run(label, () => setVenueUtilization(connection, operator!, vault, mints, books!, venueIndex, full));
  };

  return (
    <section className="card venues" aria-labelledby="venues-title">
      <div className="card__head">
        <h3 id="venues-title" className="card__title">
          랜딩처 배분
          <Info>
            금고는 자산마다 일부를 버퍼로 남기고 나머지를 랜딩처에 빌려준다. 막대는 NAV 대비 비중이고 검은 선은 그 처의 상한이다.
          </Info>
        </h3>
        <p className="ledger__total">
          <span className="label">랜딩처에 나간 가치</span>
          <span className="ledger__total-value num" title={`${usd(deployed)} ${unit}`}>
            {money(deployed)} <span className="unit">{unit}</span>
          </span>
        </p>
      </div>

      <ul className="venue-list">
        <li className="venue">
          <div className="slot__top">
            <div className="slot__name">
              <span className="asset">
                <span className="asset__symbol">버퍼</span>
                <span className="tag tag--muted">금고 보관</span>
              </span>
              <span className="asset__meta">상환은 먼저 버퍼에서 나간다</span>
            </div>
            <div className="slot__value">
              <span className="slot__usd num" title={`${usd(buffer)} ${unit}`}>
                {money(buffer)} <span className="unit">{unit}</span>
              </span>
              <span className="slot__weight">
                비중 {percent(bufferWeight)}, 자산마다 {vault.bufferBps / 100}% 이상
              </span>
            </div>
          </div>
          <div className="weight__track" aria-hidden="true">
            <span className="weight__fill weight__fill--buffer" style={{ transform: `scaleX(${Math.min(bufferWeight, 10_000) / 10_000})` }} />
            <span className="weight__cap weight__cap--floor" style={{ left: `${vault.bufferBps / 100}%` }} />
          </div>
        </li>

        {vault.venues.map((venue, venueIndex) => {
          const value = venueValue(vault, venueIndex);
          const weight = weightBps(value, navUsd);
          const over = weight > venue.maxWeightBps;
          const positions = vault.positions
            .map((position, index) => ({ position, index, book: books?.[index] ?? null }))
            .filter(({ position }) => position.venueIndex === venueIndex);
          const dry = books !== null && positions.every(({ book }) => book !== null && book.available === 0n);
          const working = busy?.startsWith(`${venue.label} `) ?? false;
          return (
            <li key={venue.label + venueIndex} className="venue">
              <div className="slot__top">
                <div className="slot__name">
                  <span className="asset">
                    <span className="asset__symbol">{venue.label}</span>
                    <span className="tag tag--muted">{KIND[venue.kind]}</span>
                    {dry && <span className="tag tag--warn">사용률 100%</span>}
                  </span>
                  <span className="asset__meta">
                    {venue.kind === "ctoken" ? "영수증 토큰(cToken)을 받는 대출 시장" : "랜딩처 장부에 몫으로 적는 은행"}
                  </span>
                </div>
                <div className="slot__value">
                  <span className="slot__usd num" title={`${usd(value)} ${unit}`}>
                    {money(value)} <span className="unit">{unit}</span>
                  </span>
                  <span className={over ? "slot__weight stale" : "slot__weight"}>
                    비중 {percent(weight)}, 상한 {venue.maxWeightBps / 100}%
                  </span>
                </div>
              </div>
              <div className="weight__track" aria-hidden="true">
                <span
                  className={over ? "weight__fill weight__fill--over" : "weight__fill"}
                  style={{ transform: `scaleX(${Math.min(weight, 10_000) / 10_000})` }}
                />
                <span className="weight__cap" style={{ left: `${venue.maxWeightBps / 100}%` }} />
              </div>

              <table className="table venue__table">
                <caption className="visually-hidden">{venue.label}에 빌려준 자산과 지금 꺼낼 수 있는 유동성</caption>
                <thead>
                  <tr>
                    <th scope="col">자산</th>
                    <th scope="col" className="num">
                      빌려준 몫
                    </th>
                    <th scope="col" className="num">
                      꺼낼 수 있는 유동성
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map(({ position, index, book }) => {
                    const slot = vault.assets[position.assetIndex];
                    const symbol = labelFor(mints[position.assetIndex], position.assetIndex);
                    return (
                      <tr key={index}>
                        <th scope="row">{symbol}</th>
                        <td className="num">
                          <span title={prettyUnits(unitsValue(position.units, position.rate), slot.decimals, 2)}>
                            {money(unitsValue(position.units, position.rate), slot.decimals)}
                          </span>
                          <span className="venue__sub">교환비 {rateText(position.rate)}</span>
                        </td>
                        <td className={book && book.available === 0n ? "num warn" : "num"}>
                          {book ? (
                            <span title={prettyUnits(book.available, slot.decimals, 2)}>{money(book.available, slot.decimals)}</span>
                          ) : (
                            "읽지 못함"
                          )}
                          {book && <span className="venue__sub">사용률 {percent(utilizationBps(book))}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {dry && (
                <p className="venue__note">
                  {venue.kind === "ctoken"
                    ? "빌려준 돈이 모두 대출 중이라 지금은 현금으로 꺼낼 수 없다. 버퍼가 모자라면 상환자는 이 처의 cToken을 받는다."
                    : "빌려준 돈이 모두 대출 중이고 몫형이라 영수증도 넘길 수 없다. 버퍼가 모자라면 그만큼은 상환이 막힌다."}
                </p>
              )}

              {operator && books && (
                <div className="venue__demo">
                  <button
                    type="button"
                    className="btn btn--quiet btn--small"
                    disabled={Boolean(busy)}
                    aria-busy={working}
                    onClick={() => toggle(venueIndex, !dry)}
                  >
                    {working && <Spinner />}
                    {dry ? "유동성 되돌리기" : "사용률 100%로 만들기"}
                  </button>
                  <Info align="end">
                    로컬 시연용. 모의 랜딩처 운영자가 {dry ? "대출을 갚아 사용률을 40%로 낮춘다" : "남은 유동성을 모두 빌린다"}. 교환비와 NAV는 그대로다.
                  </Info>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {books === null && <p className="notice">랜딩처 장부를 읽지 못했다. 예치와 상환 미리보기가 멈춘다. 잠시 뒤 다시 읽는다.</p>}
    </section>
  );
}

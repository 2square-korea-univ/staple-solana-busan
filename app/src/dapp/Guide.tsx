import type { ReactNode } from "react";
import { IS_LOCAL } from "../lib/config";
import type { Tab } from "./Actions";
import { Info } from "./ui";

export type Step = 0 | 1 | 2;

/**
 * 첫 화면의 시작 안내: 이 앱이 무엇을 하는지 한 줄과 세 단계(모의 토큰 받기, 예치, 상환).
 * 지금 할 단계는 지갑과 잔액에서 고른다. 새 계산은 없다(STAPLE이 있으면 3단계, 모의 토큰이 있으면 2단계).
 * 단계 설명은 ⓘ 안에 둔다. 화면에는 단계 이름과 그 단계의 단추만 남긴다.
 */
export function Guide({
  current,
  symbols,
  share,
  lent,
  faucet,
  onTab,
}: {
  current: Step;
  symbols: string[];
  /** 지분 토큰 이름(금고 이름). 시연 금고는 STAPLE. */
  share: string;
  /** 랜딩처에 빌려주는 금고인지. 상환 설명이 달라진다. */
  lent: boolean;
  faucet: ReactNode;
  onTab: (next: Tab, focus?: boolean) => void;
}) {
  const stepClass = (index: Step) => (index === current ? "step step--now" : "step");
  const here = (index: Step) => (index === current ? ("step" as const) : undefined);
  const button = (index: Step) => (index === current ? "btn btn--soft btn--small" : "btn btn--quiet btn--small");

  return (
    <section className="guide" aria-labelledby="guide-title">
      <div className="guide__head">
        <h1 id="guide-title" className="guide__title">
          여러 자산을 금고에 맡기고 {share} 하나로 받는다
        </h1>
        <p className="guide__lead">
          {IS_LOCAL
            ? "로컬 validator에서 모의 토큰으로 해 보는 시연이다. 실제 돈은 들지 않는다."
            : "devnet에서 모의 토큰으로 해 보는 시연이다. 실제 돈은 들지 않는다."}
        </p>
      </div>
      <ol className="steps">
        <li className={stepClass(0)} aria-current={here(0)}>
          <span className="step__no" aria-hidden="true">
            1
          </span>
          <div className="step__body">
            <div className="step__top">
              <h2 className="step__title">모의 토큰 받기</h2>
              <Info>
                faucet에서 시연용 토큰({symbols.filter((symbol) => symbol !== "wSOL").join(", ")})을 지갑마다 한 번 받는다.
                {symbols.includes("wSOL") && " wSOL은 지갑의 SOL을 감싸 넣으므로 SOL을 받는다."}
              </Info>
            </div>
            {faucet}
          </div>
        </li>
        <li className={stepClass(1)} aria-current={here(1)}>
          <span className="step__no" aria-hidden="true">
            2
          </span>
          <div className="step__body">
            <div className="step__top">
              <h2 className="step__title">예치</h2>
              <Info>자산을 금고에 넣고, 넣은 가치만큼 {share}을 받는다.</Info>
            </div>
            <button type="button" className={button(1)} onClick={() => onTab("deposit", true)}>
              예치 열기
            </button>
          </div>
        </li>
        <li className={stepClass(2)} aria-current={here(2)}>
          <span className="step__no" aria-hidden="true">
            3
          </span>
          <div className="step__body">
            <div className="step__top">
              <h2 className="step__title">상환</h2>
              <Info align="end">
                {share}을 돌려주고, 금고의 모든 자산을 내 지분만큼 받는다.
                {lent && " 버퍼가 모자라면 랜딩처에서 꺼내 주고, 랜딩처 사용률이 100%면 그 처의 영수증 토큰으로 준다."}
              </Info>
            </div>
            <button type="button" className={button(2)} onClick={() => onTab("redeem", true)}>
              상환 열기
            </button>
          </div>
        </li>
      </ol>
    </section>
  );
}

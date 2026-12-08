import type { ReactNode } from "react";
import { IS_LOCAL } from "../lib/config";
import type { Tab } from "./Actions";
import { Info } from "./ui";

export type Step = 0 | 1 | 2;

/**
 * 첫 화면의 시작 안내: 이 앱이 무엇을 하는지 한 줄과 세 단계(모의 토큰 받기, 예치, 상환).
 * 지금 할 단계는 지갑과 잔액에서 고른다. 새 계산은 없다(STAPLE이 있으면 3단계, 모의 토큰이 있으면 2단계).
 * 단계 설명은 ⓘ에 두고, 화면에는 단계 이름과 그 단계의 버튼만 둔다.
 */
export function Guide({
  current,
  symbols,
  faucet,
  onTab,
}: {
  current: Step;
  symbols: string[];
  faucet: ReactNode;
  onTab: (next: Tab, focus?: boolean) => void;
}) {
  const stepClass = (index: Step) => (index === current ? "step step--now" : "step");
  const here = (index: Step) => (index === current ? ("step" as const) : undefined);

  return (
    <section className="guide" aria-labelledby="guide-title">
      <div className="guide__head">
        <h1 id="guide-title" className="guide__title">
          여러 자산을 금고에 맡기고 STAPLE 하나로 받는다
        </h1>
        <p className="guide__lead">
          {IS_LOCAL
            ? "로컬 validator에서 모의 토큰으로 해 보는 시연이다. 실제 돈은 들지 않는다."
            : "devnet에서 모의 토큰으로 해 보는 시연이다. 실제 돈은 들지 않는다."}
        </p>
      </div>
      <ol className="steps">
        <li className={stepClass(0)} aria-current={here(0)}>
          <div className="step__head">
            <span className="step__no" aria-hidden="true">
              1
            </span>
            <h2 className="step__title">모의 토큰 받기</h2>
            <Info label="모의 토큰 받기">faucet에서 시연용 토큰({symbols.join(", ")})을 지갑마다 한 번 받는다.</Info>
          </div>
          {faucet}
        </li>
        <li className={stepClass(1)} aria-current={here(1)}>
          <div className="step__head">
            <span className="step__no" aria-hidden="true">
              2
            </span>
            <h2 className="step__title">예치</h2>
            <Info label="예치">자산을 금고에 넣고, 넣은 가치만큼 STAPLE을 받는다.</Info>
          </div>
          <button type="button" className="btn btn--quiet btn--small" onClick={() => onTab("deposit", true)}>
            예치 열기
          </button>
        </li>
        <li className={stepClass(2)} aria-current={here(2)}>
          <div className="step__head">
            <span className="step__no" aria-hidden="true">
              3
            </span>
            <h2 className="step__title">상환</h2>
            <Info label="상환" align="end">
              STAPLE을 돌려주고, 금고의 모든 자산을 내 지분만큼 받는다.
            </Info>
          </div>
          <button type="button" className="btn btn--quiet btn--small" onClick={() => onTab("redeem", true)}>
            상환 열기
          </button>
        </li>
      </ol>
    </section>
  );
}

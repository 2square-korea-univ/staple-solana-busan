import { useId, useState, type ReactNode } from "react";
import type { PublicKey } from "@solana/web3.js";
import { explorerUrl } from "../lib/config";
import { short } from "../lib/staple";
import type { ActivityEntry } from "./hooks";

export function Address({ value, size = 4, label }: { value: PublicKey | string; size?: number; label?: string }) {
  const text = typeof value === "string" ? value : value.toBase58();
  return (
    <a className="addr" href={explorerUrl("address", text)} target="_blank" rel="noreferrer" title={text} aria-label={label ? `${label} ${text}` : text}>
      {short(text, size)}
    </a>
  );
}

export function Signature({ value }: { value: string }) {
  return (
    <a className="addr" href={explorerUrl("tx", value)} target="_blank" rel="noreferrer" title={value}>
      {short(value, 6)}
    </a>
  );
}

/** 작업 하나의 결과. 성공이면 서명, 실패면 사유와 로그. */
export function Outcome({ entry }: { entry: ActivityEntry | null }) {
  const [open, setOpen] = useState(false);
  if (!entry || entry.status === "pending") return null;
  if (entry.status === "done") {
    return (
      <div className="outcome outcome--done" role="status">
        <p className="outcome__title">{entry.label} 완료</p>
        {entry.detail && <p className="outcome__detail">{entry.detail}</p>}
        {entry.signatures.length > 0 && (
          <p className="outcome__line">
            서명{" "}
            {entry.signatures.map((signature) => (
              <Signature key={signature} value={signature} />
            ))}
          </p>
        )}
      </div>
    );
  }
  const error = entry.error!;
  return (
    <div className="outcome outcome--failed" role="alert">
      <p className="outcome__title">
        {error.title}
        {error.code && <code className="outcome__code">{error.code}</code>}
      </p>
      <p className="outcome__line">{error.detail}</p>
      {error.logs && error.logs.length > 0 && (
        <>
          <button type="button" className="link-button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            {open ? "프로그램 로그 접기" : "프로그램 로그 보기"}
          </button>
          {open && <pre className="outcome__logs">{error.logs.join("\n")}</pre>}
        </>
      )}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner keep-motion" aria-hidden="true" />;
}

/** 설명 문장은 화면에 늘어놓지 않고 ⓘ 단추 뒤에 둔다. 마우스를 올리거나 키보드로 단추에 닿으면 열린다. */
export function Info({ children, label = "설명", align = "start" }: { children: ReactNode; label?: string; align?: "start" | "end" }) {
  const id = useId();
  return (
    <span className={align === "end" ? "tip tip--end" : "tip"}>
      <button type="button" className="tip__btn" aria-label={label} aria-describedby={id}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
          <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M8 7.3v3.9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="8" cy="4.9" r="0.95" fill="currentColor" />
        </svg>
      </button>
      <span role="tooltip" id={id} className="tip__body">
        {children}
      </span>
    </span>
  );
}

/** 토큰 표시. 모의 자산이라 실제 로고 대신 기호 첫 글자를 자산 색 원 안에 쓴다. */
export function TokenMark({ symbol, tone, size = "m" }: { symbol: string; tone: number | "share"; size?: "s" | "m" | "l" }) {
  const core = symbol.replace(/^[a-z]+(?=[A-Z])/, "");
  const letter = (core || symbol).slice(0, 1).toUpperCase();
  const toneClass = tone === "share" ? "token--share" : `token--${tone % 4}`;
  return (
    <span className={`token ${toneClass} token--${size}`} aria-hidden="true">
      {letter}
    </span>
  );
}

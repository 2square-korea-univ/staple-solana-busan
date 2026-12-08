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

/**
 * 라벨 옆의 ⓘ. 설명은 화면에 늘어놓지 않고 여기에 둔다.
 * 마우스를 올리거나 키보드로 닿거나 누르면 보이고, Esc나 바깥을 누르면 닫힌다. 화면 읽기는 aria-describedby로 바로 읽는다.
 */
export function Info({ label, children, align = "start" }: { label: string; children: ReactNode; align?: "start" | "end" }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className={`info info--${align}`} data-open={open}>
      <button
        type="button"
        className="info__button"
        aria-label={`${label} 설명`}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" strokeWidth="1.25" />
          <path d="M8 7.25v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="8" cy="4.9" r="0.95" fill="currentColor" />
        </svg>
      </button>
      <span role="tooltip" id={id} className="info__tip">
        {children}
      </span>
    </span>
  );
}

export function Spinner() {
  return <span className="spinner keep-motion" aria-hidden="true" />;
}

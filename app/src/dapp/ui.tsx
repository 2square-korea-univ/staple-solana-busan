import { useEffect, useId, useRef, useState, type ReactNode } from "react";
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

/**
 * ⓘ 설명. 누르거나 키보드로 닿으면 바로, 마우스를 올리면 잠깐 뒤에 말풍선이 뜬다. Esc나 바깥 클릭으로 닫는다.
 * 좁은 화면에서는 말풍선이 화면 아래쪽 시트로 뜬다.
 * 설명 글은 aria-describedby로 단추에 이어져 화면 낭독기가 읽는다.
 */
export function Info({ children, label = "설명 보기", align = "start" }: { children: ReactNode; label?: string; align?: "start" | "end" | "center" }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <span ref={root} className={`tip tip--${align}`} data-open={open || undefined}>
      <button
        type="button"
        className="tip__button"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setOpen(true);
        }}
        onBlur={() => setOpen(false)}
      >
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 9v5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="10" cy="6.3" r="1.05" fill="currentColor" />
        </svg>
      </button>
      <span role="tooltip" id={id} className="tip__bubble">
        {children}
      </span>
    </span>
  );
}

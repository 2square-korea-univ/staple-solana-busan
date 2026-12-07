import { useState } from "react";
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

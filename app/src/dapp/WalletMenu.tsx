import { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { short } from "../lib/staple";
import { fixed } from "./format";
import { DemoWalletName } from "./demoWallet";

const INSTALL: Record<string, string> = {
  Phantom: "https://phantom.com/download",
  Solflare: "https://solflare.com/download",
};

export function WalletMenu({ sol }: { sol: bigint | null }) {
  const { wallets, wallet, publicKey, select, disconnect, connecting } = useWallet();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const choices = wallets.filter(
    (item, index, list) => list.findIndex((other) => other.adapter.name === item.adapter.name) === index,
  );

  return (
    <div className="wallet" ref={root}>
      <button
        type="button"
        className={publicKey ? "btn btn--quiet wallet__trigger" : "btn btn--primary wallet__trigger"}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={connecting}
        onClick={() => setOpen((value) => !value)}
      >
        {publicKey ? (
          <>
            <span className="num">{short(publicKey)}</span>
            {sol !== null && <span className="wallet__sol num">{fixed(sol, 9)} SOL</span>}
          </>
        ) : connecting ? (
          "연결 중"
        ) : (
          "지갑 연결"
        )}
      </button>
      {open && (
        <div className="menu" role="menu">
          {publicKey && wallet && (
            <div className="menu__head">
              <p className="menu__label">{wallet.adapter.name === DemoWalletName ? "데모 지갑" : wallet.adapter.name}</p>
              <p className="mono menu__key">{publicKey.toBase58()}</p>
            </div>
          )}
          {!publicKey &&
            choices.map((item) => {
              const installed =
                item.readyState === WalletReadyState.Installed || item.readyState === WalletReadyState.Loadable;
              const demo = item.adapter.name === DemoWalletName;
              if (!installed && INSTALL[item.adapter.name]) {
                return (
                  <a
                    key={item.adapter.name}
                    role="menuitem"
                    className="menu__item"
                    href={INSTALL[item.adapter.name]}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <img src={item.adapter.icon} alt="" width={20} height={20} />
                    {item.adapter.name} 설치
                  </a>
                );
              }
              return (
                <button
                  key={item.adapter.name}
                  type="button"
                  role="menuitem"
                  className="menu__item"
                  onClick={() => {
                    select(item.adapter.name);
                    setOpen(false);
                  }}
                >
                  <img src={item.adapter.icon} alt="" width={20} height={20} />
                  <span>
                    {demo ? "데모 지갑" : item.adapter.name}
                    <small>{demo ? "브라우저 임시 키, 로컬 시연용" : "브라우저 확장"}</small>
                  </span>
                </button>
              );
            })}
          {publicKey && (
            <>
              <button
                type="button"
                role="menuitem"
                className="menu__item"
                onClick={() => {
                  navigator.clipboard?.writeText(publicKey.toBase58()).catch(() => undefined);
                  setOpen(false);
                }}
              >
                주소 복사
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu__item"
                onClick={() => {
                  disconnect().catch(() => undefined);
                  setOpen(false);
                }}
              >
                연결 끊기
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}


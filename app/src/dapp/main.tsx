import "../lib/polyfills";
import { StrictMode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { IS_LOCAL, RPC_URL } from "../lib/config";
import { App } from "./App";
import { DemoWalletAdapter } from "./demoWallet";
import "./app.css";

// 툴팁은 스크립트가 돌 때만 숨겨 두고 마우스나 키보드로 연다. 스크립트가 없으면 설명이 그대로 보인다.
document.documentElement.classList.add("js");

const demo = new DemoWalletAdapter();

function Root() {
  // 데모 지갑은 로컬 validator 전용이다. devnet에서는 수수료 SOL을 줄 곳이 없으므로 빼고,
  // 지갑 없이 읽기 전용으로 보거나 Phantom, Solflare를 쓴다.
  const wallets = useMemo(
    () => [...(IS_LOCAL ? [demo] : []), new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    [],
  );
  return (
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={wallets} autoConnect onError={(error) => console.warn("wallet", error)}>
        <App demo={demo} />
      </WalletProvider>
    </ConnectionProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);

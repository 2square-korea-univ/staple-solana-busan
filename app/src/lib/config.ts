// 네트워크 설정. 기본은 로컬 validator다. Vite 환경변수로 바꾼다.
//
//   VITE_STPL_CLUSTER       localnet(기본) | devnet
//   VITE_STPL_RPC_URL       RPC 주소. 없으면 클러스터 기본값
//   VITE_STPL_PROGRAM_ID    프로그램 ID. 없으면 IDL의 주소
//   VITE_STPL_VAULT_ADMIN   처음 열 금고의 관리자 주소(금고 주소는 관리자 키에서 나온다)

import { PublicKey } from "@solana/web3.js";
import idl from "../idl/staple_vault.json";

export type Cluster = "localnet" | "devnet";

const env = import.meta.env;

export const CLUSTER: Cluster = env.VITE_STPL_CLUSTER === "devnet" ? "devnet" : "localnet";

const DEFAULT_RPC: Record<Cluster, string> = {
  localnet: "http://127.0.0.1:8899",
  devnet: "https://api.devnet.solana.com",
};

export const RPC_URL: string = env.VITE_STPL_RPC_URL || DEFAULT_RPC[CLUSTER];
export const PROGRAM_ID = new PublicKey(env.VITE_STPL_PROGRAM_ID || idl.address);
export const DEFAULT_VAULT_ADMIN: string | undefined = env.VITE_STPL_VAULT_ADMIN || undefined;

/** 로컬 validator에서만 에어드롭과 모의 토큰 발행을 기본으로 켠다. */
export const IS_LOCAL = CLUSTER === "localnet";

export function explorerUrl(kind: "tx" | "address", value: string): string {
  const query =
    CLUSTER === "devnet" && !env.VITE_STPL_RPC_URL
      ? "cluster=devnet"
      : `cluster=custom&customUrl=${encodeURIComponent(RPC_URL)}`;
  return `https://explorer.solana.com/${kind}/${value}?${query}`;
}

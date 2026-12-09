// 네트워크 설정. 기본은 로컬 validator다. Vite 환경변수로 바꾼다.
//
//   VITE_STPL_CLUSTER       localnet(기본) | devnet
//   VITE_STPL_RPC_URL       RPC 주소. 없으면 클러스터 기본값
//   VITE_STPL_PROGRAM_ID    프로그램 ID. 없으면 IDL의 주소
//   VITE_STPL_VAULT_ADMIN   처음 열 금고의 관리자 주소(금고 주소는 관리자 키에서 나온다)
//
// devnet 기본값(관리자 주소, 모의 자산 기호)은 src/deployments/devnet.json에서 읽는다.
// 이 파일은 공개 주소만 담는다. app/scripts/devnet-init.ts가 쓴다.

import { PublicKey } from "@solana/web3.js";
import idl from "../idl/staple_vault.json";
import devnet from "../deployments/devnet.json";

export type Cluster = "localnet" | "devnet";

const env = import.meta.env;

// `vite build --mode devnet`(yarn build:devnet)도 devnet이다. 저장소가 .env.* 파일을 받지 않으므로 모드 이름으로 정한다.
export const CLUSTER: Cluster = env.VITE_STPL_CLUSTER === "devnet" || env.MODE === "devnet" ? "devnet" : "localnet";

const DEFAULT_RPC: Record<Cluster, string> = {
  localnet: "http://127.0.0.1:8899",
  devnet: "https://api.devnet.solana.com",
};

export const RPC_URL: string = env.VITE_STPL_RPC_URL || DEFAULT_RPC[CLUSTER];
export const PROGRAM_ID = new PublicKey(env.VITE_STPL_PROGRAM_ID || idl.address);
export const DEFAULT_VAULT_ADMIN: string | undefined =
  env.VITE_STPL_VAULT_ADMIN || (CLUSTER === "devnet" ? devnet.vaultAdmin ?? undefined : undefined);

/** 배포 기록의 바스켓 하나(devnet). `app/scripts/devnet-baskets.ts`가 쓴다. */
export type DeployedBasket = {
  name: string;
  admin: string;
  vault: string;
  assets: { symbol: string; mint: string }[];
  lookupTable: string | null;
};

const DEVNET_BASKETS: DeployedBasket[] =
  CLUSTER === "devnet" ? ((devnet as { baskets?: DeployedBasket[] }).baskets ?? []) : [];

/** 배포 기록에 있는 모의 자산 기호(mint 주소 → 기호). SPL Token mint에는 온체인 이름이 없다. */
export const KNOWN_SYMBOLS: Record<string, string> =
  CLUSTER === "devnet"
    ? Object.fromEntries(
        [...(devnet.assets as { mint: string; symbol: string }[]), ...DEVNET_BASKETS.flatMap((basket) => basket.assets)].map(
          (asset) => [asset.mint, asset.symbol],
        ),
      )
    : {};

/** 배포 기록에 있는 금고(관리자 주소와 이름). 금고 고르기가 처음부터 보여 준다. 이름이 빈 칸이면 시연 금고다. */
export const DEPLOYED_VAULTS: { admin: string; name: string }[] =
  CLUSTER === "devnet"
    ? [
        ...DEVNET_BASKETS.map((basket) => ({ admin: basket.admin, name: basket.name })),
        ...(devnet.vaultAdmin ? [{ admin: devnet.vaultAdmin, name: "" }] : []),
      ]
    : [];

/** devnet SOL을 사람이 받는 곳. devnet RPC의 에어드롭은 막혀 있다. */
export const DEVNET_SOL_FAUCET = "https://faucet.solana.com";

/** 랜딩 페이지 주소. GitHub Pages처럼 하위 경로에 올려도 맞게 Vite의 base를 따른다. */
export const LANDING_URL: string = env.BASE_URL;

/** 로컬 validator에서만 에어드롭과 모의 토큰 발행을 기본으로 켠다. */
export const IS_LOCAL = CLUSTER === "localnet";

export function explorerUrl(kind: "tx" | "address", value: string): string {
  const query =
    CLUSTER === "devnet" && !env.VITE_STPL_RPC_URL
      ? "cluster=devnet"
      : `cluster=custom&customUrl=${encodeURIComponent(RPC_URL)}`;
  return `https://explorer.solana.com/${kind}/${value}?${query}`;
}

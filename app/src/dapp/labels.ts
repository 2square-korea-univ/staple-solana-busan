import type { PublicKey } from "@solana/web3.js";
import { KNOWN_SYMBOLS } from "../lib/config";
import type { MintInfo } from "../lib/vault";
import { readJson, writeJson } from "./storage";

type Labels = Record<string, string>;

/** 이 브라우저가 만든 모의 자산의 기호를 기억한다(SPL Token mint에는 온체인 이름이 없다). */
export function rememberLabel(mint: PublicKey, symbol: string): void {
  const labels = readJson<Labels>("labels", {});
  labels[mint.toBase58()] = symbol;
  writeJson("labels", labels);
}

/** 자산 이름: Token-2022 메타데이터 > 배포 기록 > 이 브라우저의 기록 > "자산 n". */
export function labelFor(info: MintInfo | undefined, index: number): string {
  if (info?.symbol) return info.symbol;
  const key = info?.mint.toBase58();
  if (key && KNOWN_SYMBOLS[key]) return KNOWN_SYMBOLS[key];
  const labels = readJson<Labels>("labels", {});
  return (key && labels[key]) || `자산 ${index + 1}`;
}

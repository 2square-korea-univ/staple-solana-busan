// 로컬 시연용 데모 지갑. 브라우저가 만든 임시 키로 서명한다.
// 키는 이 브라우저의 localStorage에만 있다. 실제 자산을 넣으면 안 된다.

import {
  BaseSignerWalletAdapter,
  WalletName,
  WalletNotConnectedError,
  WalletReadyState,
  type TransactionOrVersionedTransaction,
} from "@solana/wallet-adapter-base";
import { Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { readJson, writeJson } from "./storage";

type Stored = { active: number; keys: number[][] };

function load(): Stored {
  const stored = readJson<Stored>("demoWallets", { active: 0, keys: [] });
  return Array.isArray(stored.keys) ? stored : { active: 0, keys: [] };
}

function keypairAt(stored: Stored, index: number): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(stored.keys[index]));
}

/** 이 브라우저에 있는 데모 지갑 주소들. */
export function demoWalletKeys(): PublicKey[] {
  const stored = load();
  return stored.keys.map((_, index) => keypairAt(stored, index).publicKey);
}

/** 데모 지갑 중 하나의 키(모의 토큰 발행 권한 확인 등에 쓴다). */
export function demoKeypairFor(publicKey: PublicKey): Keypair | null {
  const stored = load();
  for (let index = 0; index < stored.keys.length; index += 1) {
    const keypair = keypairAt(stored, index);
    if (keypair.publicKey.equals(publicKey)) return keypair;
  }
  return null;
}

/** 모의 토큰 발행 키. 데모 금고의 모의 자산 mint 권한을 가진다. 지갑 목록에는 나오지 않는다. */
export function issuerKeypair(): Keypair {
  const secret = readJson<number[] | null>("issuer", null);
  if (secret) return Keypair.fromSecretKey(Uint8Array.from(secret));
  const keypair = Keypair.generate();
  writeJson("issuer", Array.from(keypair.secretKey));
  return keypair;
}

export const DemoWalletName = "STAPLE 데모 지갑" as WalletName<"STAPLE 데모 지갑">;

const ICON =
  "data:image/svg+xml;base64," +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#16121f"/><path d="M9 11h14M9 16h14M9 21h14" stroke="#f0b264" stroke-width="2" stroke-linecap="round"/></svg>',
  );

export class DemoWalletAdapter extends BaseSignerWalletAdapter {
  name = DemoWalletName;
  url = "https://github.com/2square-korea-univ/staple-solana-busan";
  icon = ICON;
  readonly supportedTransactionVersions = new Set(["legacy", 0] as const);

  private keypair: Keypair | null = null;
  private busy = false;

  get publicKey(): PublicKey | null {
    return this.keypair?.publicKey ?? null;
  }

  get connecting(): boolean {
    return this.busy;
  }

  get readyState(): WalletReadyState {
    return typeof window === "undefined" ? WalletReadyState.Unsupported : WalletReadyState.Loadable;
  }

  async connect(): Promise<void> {
    this.busy = true;
    try {
      const stored = load();
      if (stored.keys.length === 0) {
        stored.keys.push(Array.from(Keypair.generate().secretKey));
        stored.active = 0;
        writeJson("demoWallets", stored);
      }
      const index = Math.min(Math.max(stored.active, 0), stored.keys.length - 1);
      this.keypair = keypairAt(stored, index);
      this.emit("connect", this.keypair.publicKey);
    } finally {
      this.busy = false;
    }
  }

  async disconnect(): Promise<void> {
    this.keypair = null;
    this.emit("disconnect");
  }

  /** 다른 데모 지갑으로 바꾼다. index가 목록 길이와 같으면 새로 만든다. */
  switchTo(index: number): void {
    const stored = load();
    if (index >= stored.keys.length) {
      stored.keys.push(Array.from(Keypair.generate().secretKey));
      index = stored.keys.length - 1;
    }
    stored.active = index;
    writeJson("demoWallets", stored);
    this.keypair = keypairAt(stored, index);
    this.emit("connect", this.keypair.publicKey);
  }

  async signTransaction<T extends TransactionOrVersionedTransaction<this["supportedTransactionVersions"]>>(
    transaction: T,
  ): Promise<T> {
    const keypair = this.keypair;
    if (!keypair) throw new WalletNotConnectedError();
    if (transaction instanceof VersionedTransaction) transaction.sign([keypair]);
    else transaction.partialSign(keypair);
    return transaction;
  }
}

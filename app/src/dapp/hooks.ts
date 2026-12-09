import { useCallback, useEffect, useRef, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { DEFAULT_VAULT_ADMIN, DEPLOYED_VAULTS, PROGRAM_ID } from "../lib/config";
import { fetchVenueBooks, type VenueBook } from "../lib/baskets";
import { explainError, type Explained } from "../lib/errors";
import type { VaultState } from "../lib/staple";
import {
  fetchFaucets,
  fetchHoldings,
  fetchMintInfos,
  fetchVault,
  programDeployed,
  simulateNav,
  type FaucetState,
  type Holdings,
  type MintInfo,
  type NavView,
  type StapleProgram,
} from "../lib/vault";
import { readJson, writeJson } from "./storage";

export type Load<T> =
  | { status: "loading" }
  | { status: "error"; error: Explained }
  | { status: "ready"; data: T };

const POLL_MS = 10_000;

function parseKey(text: string | null | undefined): PublicKey | null {
  if (!text) return null;
  try {
    return new PublicKey(text.trim());
  } catch {
    return null;
  }
}

/** 열 금고의 관리자 주소. URL(?admin=) > 이 브라우저가 마지막에 연 금고 > 환경변수 순서. */
export function useVaultAdmin(): [PublicKey | null, (admin: PublicKey | null) => void] {
  const [admin, setAdminState] = useState<PublicKey | null>(() => {
    const fromUrl = parseKey(new URLSearchParams(window.location.search).get("admin"));
    return fromUrl ?? parseKey(readJson<string | null>("vaultAdmin", null)) ?? parseKey(DEFAULT_VAULT_ADMIN);
  });
  const setAdmin = useCallback((next: PublicKey | null) => {
    setAdminState(next);
    writeJson("vaultAdmin", next?.toBase58() ?? null);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("admin", next.toBase58());
    else url.searchParams.delete("admin");
    window.history.replaceState(null, "", url);
  }, []);
  return [admin, setAdmin];
}

export type KnownVault = { admin: string; name: string };

/** 이 브라우저가 연 금고(관리자 주소와 이름). 금고 고르기 줄에 나온다. 바스켓이 앞에 온다. */
const vaultOrder = (entry: KnownVault) => ["staple-usd", "staple-sol"].indexOf(entry.name) >>> 0;

export function useKnownVaults(): [KnownVault[], (admin: PublicKey, name: string) => void] {
  const [known, setKnown] = useState<KnownVault[]>(() => {
    const stored = readJson<KnownVault[]>("knownVaults", []);
    const deployed = DEPLOYED_VAULTS.filter((entry) => !stored.some((other) => other.admin === entry.admin));
    return [...stored, ...deployed].sort((a, b) => vaultOrder(a) - vaultOrder(b));
  });
  const remember = useCallback((admin: PublicKey, name: string) => {
    setKnown((list) => {
      const key = admin.toBase58();
      if (list.some((entry) => entry.admin === key && entry.name === name)) return list;
      const next = [...list.filter((entry) => entry.admin !== key), { admin: key, name }].sort((a, b) => vaultOrder(a) - vaultOrder(b));
      writeJson("knownVaults", next);
      return next;
    });
  }, []);
  return [known, remember];
}

export type ChainStatus = "checking" | "down" | "no-program" | "ok";

/** RPC가 살아 있는지, 프로그램이 배포돼 있는지. */
export function useChainStatus(connection: Connection): [ChainStatus, () => void] {
  const [status, setStatus] = useState<ChainStatus>("checking");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const deployed = await programDeployed(connection, PROGRAM_ID);
        if (alive) setStatus(deployed ? "ok" : "no-program");
      } catch {
        if (alive) setStatus("down");
      }
    };
    check();
    const timer = window.setInterval(check, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [connection, tick]);
  return [status, () => setTick((value) => value + 1)];
}

export type VaultView = {
  vault: VaultState;
  mints: MintInfo[];
  nav: NavView | null;
  /** 포지션 순서대로 랜딩처 장부. 포지션이 없으면 빈 목록, 읽지 못했으면 null. */
  books: VenueBook[] | null;
};

/** 금고 계정, 자산 mint 정보, 온체인 nav 시뮬레이션, 랜딩처 장부. 금고가 없으면 data가 null. */
export function useVault(program: StapleProgram, admin: PublicKey | null, enabled: boolean) {
  const [state, setState] = useState<Load<VaultView | null>>({ status: "loading" });
  const [tick, setTick] = useState(0);
  const adminKey = admin?.toBase58() ?? null;
  const mintCache = useRef(new Map<string, MintInfo>());

  useEffect(() => {
    if (!enabled) return;
    if (!adminKey) {
      setState({ status: "ready", data: null });
      return;
    }
    let alive = true;
    const load = async () => {
      try {
        const vault = await fetchVault(program, new PublicKey(adminKey));
        if (!vault) {
          if (alive) setState({ status: "ready", data: null });
          return;
        }
        const missing = vault.assets.map((slot) => slot.mint).filter((mint) => !mintCache.current.has(mint.toBase58()));
        for (const info of await fetchMintInfos(program.provider.connection, missing)) {
          mintCache.current.set(info.mint.toBase58(), info);
        }
        const mints = vault.assets.map((slot) => mintCache.current.get(slot.mint.toBase58())!);
        let nav: NavView | null = null;
        try {
          nav = await simulateNav(program, vault);
        } catch {
          nav = null;
        }
        let books: VenueBook[] | null = null;
        try {
          books = await fetchVenueBooks(program.provider.connection, vault);
        } catch {
          books = null;
        }
        if (alive) setState({ status: "ready", data: { vault, mints, nav, books } });
      } catch (error) {
        if (alive) setState({ status: "error", error: explainError(error) });
      }
    };
    setState((current) => (current.status === "ready" && current.data?.vault.admin.toBase58() === adminKey ? current : { status: "loading" }));
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [program, adminKey, enabled, tick]);

  return { state, refresh: () => setTick((value) => value + 1) };
}

export function useHoldings(
  connection: Connection,
  owner: PublicKey | null,
  mints: MintInfo[],
  shareMint: PublicKey | null,
  refreshKey: number,
) {
  const [holdings, setHoldings] = useState<Holdings | null>(null);
  const ownerKey = owner?.toBase58() ?? null;
  const mintKey = mints.map((info) => info.mint.toBase58()).join(",");
  const shareKey = shareMint?.toBase58() ?? null;
  const mintsRef = useRef(mints);
  mintsRef.current = mints;

  useEffect(() => {
    if (!ownerKey) {
      setHoldings(null);
      return;
    }
    let alive = true;
    const load = async () => {
      try {
        const next = await fetchHoldings(
          connection,
          new PublicKey(ownerKey),
          mintsRef.current,
          shareKey ? new PublicKey(shareKey) : null,
        );
        if (alive) setHoldings(next);
      } catch {
        // 다음 주기에 다시 읽는다.
      }
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [connection, ownerKey, mintKey, shareKey, refreshKey]);

  return holdings;
}

/** 자산 순서대로 faucet이 열렸는지, 연결한 지갑이 이미 받았는지. */
export function useFaucets(
  program: StapleProgram,
  vault: PublicKey | null,
  mints: MintInfo[],
  owner: PublicKey | null,
  refreshKey: number,
) {
  const [faucets, setFaucets] = useState<FaucetState[] | null>(null);
  const vaultKey = vault?.toBase58() ?? null;
  const ownerKey = owner?.toBase58() ?? null;
  const mintKey = mints.map((info) => info.mint.toBase58()).join(",");

  useEffect(() => {
    if (!vaultKey || !mintKey) {
      setFaucets(null);
      return;
    }
    let alive = true;
    const load = async () => {
      try {
        const next = await fetchFaucets(
          program,
          new PublicKey(vaultKey),
          mintKey.split(",").map((key) => new PublicKey(key)),
          ownerKey ? new PublicKey(ownerKey) : null,
        );
        if (alive) setFaucets(next);
      } catch {
        // 다음 주기에 다시 읽는다.
      }
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [program, vaultKey, ownerKey, mintKey, refreshKey]);

  return faucets;
}

export type ActivityEntry = {
  id: number;
  at: Date;
  label: string;
  wallet: string | null;
  status: "pending" | "done" | "failed";
  signatures: string[];
  /** 성공했을 때 보여 줄 한 줄(받은 수량 등). */
  detail?: string;
  error?: Explained;
};

export type ActionResult = string | string[] | void | { signatures: string[]; detail?: string };

/** 작업 실행기. 결과(서명 또는 오류)를 활동 기록에 남기고 화면을 새로 읽게 한다. */
export function useActions(onSettled: () => void) {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const counter = useRef(0);

  const run = useCallback(
    async (
      label: string,
      wallet: PublicKey | null,
      action: () => Promise<ActionResult>,
    ): Promise<ActivityEntry> => {
      counter.current += 1;
      const id = counter.current;
      const pending: ActivityEntry = {
        id,
        at: new Date(),
        label,
        wallet: wallet?.toBase58() ?? null,
        status: "pending",
        signatures: [],
      };
      setBusy(label);
      setEntries((list) => [pending, ...list].slice(0, 40));
      let settled: ActivityEntry;
      try {
        const result = await action();
        if (result && typeof result === "object" && !Array.isArray(result)) {
          settled = { ...pending, status: "done", signatures: result.signatures, detail: result.detail };
        } else {
          const signatures = result ? (Array.isArray(result) ? result : [result]) : [];
          settled = { ...pending, status: "done", signatures };
        }
      } catch (error) {
        console.error(label, error);
        settled = { ...pending, status: "failed", error: explainError(error) };
      }
      setEntries((list) => list.map((entry) => (entry.id === id ? settled : entry)));
      setBusy(null);
      onSettled();
      return settled;
    },
    [onSettled],
  );

  return { entries, busy, run };
}

/** 지금 시각(초). 화면의 "몇 분 전" 표시를 30초마다 갱신한다. */
export function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

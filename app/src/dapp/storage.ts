// 브라우저 저장소. 쓰지 못하는 환경(사생활 보호 창 등)에서도 화면은 그대로 돈다.
// 키는 RPC 주소별로 나눈다. 로컬 validator를 새로 켜면 금고와 잔액은 사라지지만 키는 남는다.

import { RPC_URL } from "../lib/config";

const scope = (name: string) => `stpl.${name}.${RPC_URL}`;

export function readJson<T>(name: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(scope(name));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(name: string, value: unknown): void {
  try {
    window.localStorage.setItem(scope(name), JSON.stringify(value));
  } catch {
    // 저장하지 못해도 이번 화면에서는 메모리 값으로 계속한다.
  }
}

// 바스켓 화면을 브라우저에서 눌러 본다(헤드리스 Chrome, DevTools 프로토콜을 직접 쓴다. 새 의존성 없음).
// 개발 서버를 띄우고, 데모 지갑으로 연결해 바스켓 만들기 → 예치 → 버퍼 상환 → 랜딩처 출금 상환 →
// 사용률 100%에서 영수증 토큰으로 받기 → staple-sol 전환과 wSOL 예치까지 화면의 단추로 한다.
//
//   bash app/scripts/localnet.sh            # validator, STAPLE, 모의 랜딩처 두 개
//   cd app && yarn e2e:ui                   # 이 파일
//
// 환경변수
//   STPL_RPC_URL   RPC 주소 (기본 http://127.0.0.1:8899)
//   STPL_UI_PORT   개발 서버 포트 (기본 5199)
//   STPL_SHOTS     화면 캡처를 둘 폴더 (없으면 캡처하지 않는다)
//   CHROME_PATH    Chrome 실행 파일 (기본 macOS 경로)

import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RPC_URL = process.env.STPL_RPC_URL ?? "http://127.0.0.1:8899";
const UI_PORT = Number(process.env.STPL_UI_PORT ?? 5199);
const DEBUG_PORT = UI_PORT + 1000;
const SHOTS = process.env.STPL_SHOTS ?? null;
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP_URL = `http://localhost:${UI_PORT}/app/`;

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `: ${detail}` : ""}`);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitHttp(url: string, timeoutMs: number) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {
      // 아직 뜨지 않았다.
    }
    await sleep(250);
  }
  throw new Error(`${url} 이 ${timeoutMs / 1000}초 안에 응답하지 않았다`);
}

/** DevTools 프로토콜 한 페이지. 명령을 보내고 같은 id의 응답을 기다린다. */
class Page {
  private next = 1;
  private waiting = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  private constructor(private socket: WebSocket) {
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      const pending = message.id ? this.waiting.get(message.id) : undefined;
      if (!pending) return;
      this.waiting.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
  }

  static async open(url: string): Promise<Page> {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    return new Page(socket);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.next++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.waiting.set(id, { resolve, reject }));
  }

  async eval<T>(expression: string): Promise<T> {
    const result = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? "evaluate 실패");
    return result.result.value as T;
  }

  async waitFor(label: string, expression: string, timeoutMs = 30_000): Promise<boolean> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (await this.eval<boolean>(`Boolean(${expression})`).catch(() => false)) return true;
      await sleep(250);
    }
    check(label, false, `${timeoutMs / 1000}초 안에 보이지 않았다`);
    return false;
  }

  /** 글자가 든 단추(또는 링크)를 누른다. scope는 CSS 선택자. */
  click(text: string, scope = "body"): Promise<boolean> {
    return this.eval<boolean>(`(() => {
      const root = document.querySelector(${JSON.stringify(scope)});
      const target = root && [...root.querySelectorAll("button, a")].find((el) => el.textContent.includes(${JSON.stringify(text)}) && !el.disabled);
      if (!target) return false;
      target.click();
      return true;
    })()`);
  }

  /** React 입력칸에 값을 넣는다(네이티브 setter + input 이벤트). */
  fill(selector: string, value: string): Promise<boolean> {
    return this.eval<boolean>(`(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      if (!input) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
  }

  text(selector: string): Promise<string> {
    return this.eval<string>(`(document.querySelector(${JSON.stringify(selector)})?.innerText ?? "")`);
  }

  async viewport(width: number, height: number) {
    await this.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 600 });
  }

  async shot(name: string) {
    if (!SHOTS) return;
    const { data } = await this.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    writeFileSync(join(SHOTS, name), Buffer.from(data, "base64"));
    console.log(`      캡처 ${join(SHOTS, name)}`);
  }

  close() {
    this.socket.close();
  }
}

/** 작업 결과 카드가 뜰 때까지 기다린다. 실패면 사유를 찍는다. */
/** 결과 카드의 지금 글(없으면 빈 글). 단추를 누르기 전에 읽어 두면 settle이 이전 결과를 이번 결과로 착각하지 않는다. */
async function outcomeText(page: Page, scope: string) {
  return page.eval<string>(`(() => {
    const el = document.querySelector(${JSON.stringify(`${scope} .outcome--done, ${scope} .outcome--failed`)});
    return el ? el.className + "|" + el.innerText : "";
  })()`);
}

/** 금고 NAV 숫자. 작업이 끝난 뒤 앱이 금고를 다시 읽어 이 값이 바뀔 때까지 기다리는 데 쓴다. */
const NAV_TEXT = `(document.querySelector(".summary__figure .hero-figure__value")?.textContent ?? "")`;
const navText = (page: Page) => page.eval<string>(NAV_TEXT);

/**
 * 작업이 끝나면 앱이 금고를 다시 읽는다. 그 전에 다음 상환 계획을 짜면 옛 금고 구성으로 하한을 잡아
 * SlippageExceeded로 거절된다. 화면의 NAV가 바뀔 때까지 기다린다.
 */
async function waitNavChange(page: Page, label: string, before: string) {
  await page.waitFor(label, `${NAV_TEXT} !== ${JSON.stringify(before)}`);
}

/** 단추를 누른 뒤 결과 카드가 before와 다른 완료나 실패로 바뀔 때까지 기다린다. */
async function settle(page: Page, label: string, scope: string, before: string, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const now = await outcomeText(page, scope);
    if (now && now !== before) {
      const [className, text] = [now.slice(0, now.indexOf("|")), now.slice(now.indexOf("|") + 1).replace(/\s+/g, " ")];
      const ok = className.includes("outcome--done");
      check(label, ok, ok ? text.slice(0, 160) : text.slice(0, 300));
      return ok;
    }
    await sleep(300);
  }
  check(label, false, "시간 초과");
  return false;
}

/** 활동 기록의 맨 위 줄이 이 작업으로 끝났는지(결과 카드가 없는 단추용). 끝나면 "확정", 실패면 오류 이름이 찍힌다. */
async function settleActivity(page: Page, label: string, name: string, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  const state = `(() => {
    const row = document.querySelector(".activity tbody tr");
    if (!row || !row.innerText.includes(${JSON.stringify(name)})) return "none";
    if (row.querySelector(".result--done")) return "done";
    if (row.querySelector(".result--failed")) return "failed:" + row.innerText;
    return "pending";
  })()`;
  while (Date.now() < until) {
    const value = await page.eval<string>(state);
    if (value === "done") {
      check(label, true);
      return true;
    }
    if (value.startsWith("failed:")) {
      check(label, false, value.slice(7).replace(/\s+/g, " "));
      return false;
    }
    await sleep(300);
  }
  check(label, false, "시간 초과");
  return false;
}

async function run(page: Page) {
  await page.viewport(1280, 900);
  await page.send("Page.navigate", { url: APP_URL });
  await page.waitFor("앱 열림", `document.querySelector(".bar")`);
  // 데모 지갑을 고른 채로 다시 연다(wallet-adapter의 autoConnect가 이 이름을 읽는다).
  await page.eval(`localStorage.setItem("walletName", JSON.stringify("STAPLE 데모 지갑"))`);
  await page.send("Page.navigate", { url: APP_URL });
  await page.waitFor("처음 화면에 바스켓 데모 카드", `document.querySelector("#basket-setup-title")`, 30_000);

  check("바스켓 데모 만들기 누름", await page.click("바스켓 데모 만들기", ".setup"));
  await page.waitFor("staple-usd가 열림", `document.querySelector("#vault-title")?.textContent === "staple-usd"`, 180_000);
  await page.waitFor("랜딩처 카드", `document.querySelectorAll(".venue").length === 4`);
  const summary = await page.text(".summary");
  check("NAV 2,010.00 USD", summary.includes("2,010.00") && summary.includes("USD"), summary.replace(/\s+/g, " ").slice(0, 120));
  check("지분 토큰 1개 가격 표시", summary.includes("staple-usd 1개 가격"));
  const venues = await page.text(".venues");
  for (const expected of ["버퍼", "Kamino형", "Save형", "marginfi형", "상한 40%", "상한 30%", "상한 25%", "cToken형", "몫형"]) {
    check(`랜딩처 카드에 ${expected}`, venues.includes(expected));
  }
  const switcher = await page.text(".switcher");
  check("금고 고르기에 두 바스켓", switcher.includes("staple-usd") && switcher.includes("staple-sol"), switcher.replace(/\s+/g, " "));
  await page.shot("01-staple-usd.png");

  check("SOL 받기 누름", await page.click("SOL 2개 받기", ".guide"));
  await settleActivity(page, "SOL 2개 받음", "SOL 2개 받기");
  await page.waitFor("모의 토큰 받기 단추", `[...document.querySelectorAll(".guide button")].some((b) => b.textContent.includes("모의 토큰 받기") && !b.disabled)`);
  check("모의 토큰 받기 누름", await page.click("모의 토큰 받기", ".guide"));
  await settleActivity(page, "모의 토큰 받음", "모의 토큰 받기");

  await page.waitFor("지갑에 mUSDC", `document.querySelector(".holdings")?.innerText.includes("1,000")`);
  await page.fill("#deposit-amount", "1000");
  await page.waitFor("받을 staple-usd 미리보기", `document.querySelector(".receive__figure")?.textContent === "1,000.00"`);
  const depBefore = await outcomeText(page, ".actions");
  const navBeforeDeposit = await navText(page);
  check("예치하기 누름", await page.click("예치하기", ".actions"));
  await settle(page, "1,000 mUSDC 예치", ".actions", depBefore);
  await waitNavChange(page, "예치 뒤 NAV 갱신", navBeforeDeposit);

  check("상환 탭", await page.click("상환", ".tabs"));
  await page.fill("#redeem-amount", "100");
  await page.waitFor("버퍼만 쓰는 상환 경로", `[...document.querySelectorAll(".route")].every((el) => el.textContent.includes("버퍼에서"))`);
  const r100Before = await outcomeText(page, ".actions");
  const navBeforeRedeem = await navText(page);
  check("상환하기(100) 누름", await page.click("상환하기", ".actions"));
  await settle(page, "100 staple-usd 상환(버퍼)", ".actions", r100Before, 90_000);
  await waitNavChange(page, "상환 뒤 NAV 갱신", navBeforeRedeem);

  await page.fill("#redeem-amount", "850");
  await page.waitFor("Save형에서 꺼내는 경로", `document.querySelector(".actions")?.innerText.includes("Save형에서 꺼냄")`);
  check("랜딩처 출금 안내", (await page.text(".actions .callout")).includes("버퍼가 모자라 랜딩처에서 꺼내 보낸다"));
  await page.shot("02-redeem-venue-withdraw.png");
  const r850Before = await outcomeText(page, ".actions");
  check("상환하기(850) 누름", await page.click("상환하기", ".actions"));
  await settle(page, "850 staple-usd 상환(Save형 출금 포함)", ".actions", r850Before, 90_000);

  check("Save형 사용률 100% 누름", await page.eval<boolean>(`(() => {
    const row = [...document.querySelectorAll(".venue")].find((el) => el.querySelector(".asset__symbol")?.textContent === "Save형");
    const button = row && [...row.querySelectorAll("button")].find((b) => b.textContent.includes("사용률 100%로"));
    if (!button) return false;
    button.click();
    return true;
  })()`));
  await page.waitFor(
    "Save형 사용률 100% 표시",
    `[...document.querySelectorAll(".venue")].some((el) => el.querySelector(".asset__symbol")?.textContent === "Save형" && el.querySelector(".tag--warn"))`,
    60_000,
  );
  await page.shot("03-save-utilization-100.png");

  await page.eval(`[...document.querySelectorAll(".actions .chip")].find((b) => b.textContent.startsWith("보유"))?.click()`);
  await page.waitFor("영수증 토큰으로 받는 경로", `document.querySelector(".actions")?.innerText.includes("Save형 cToken")`);
  check("사용률 100% 안내", (await page.text(".actions .callout--warn")).includes("Save형 사용률 100%"));
  await page.waitFor("상환하기 단추가 켜짐", `[...document.querySelectorAll(".actions button[type=submit]")].some((b) => !b.disabled)`);
  await page.shot("04-redeem-in-kind.png");
  const rallBefore = await outcomeText(page, ".actions");
  check("상환하기(남은 전부) 누름", await page.click("상환하기", ".actions"));
  await settle(page, "남은 staple-usd 상환(Save형 cToken 받음)", ".actions", rallBefore, 90_000);
  await page.waitFor("지갑에 Save형 cToken", `document.querySelector(".holdings")?.innerText.includes("Save형 cToken")`);
  await page.shot("05-after-in-kind.png");

  check("staple-sol로 전환", await page.click("staple-sol", ".switcher"));
  await page.waitFor("staple-sol이 열림", `document.querySelector("#vault-title")?.textContent === "staple-sol"`);
  const sol = await page.text(".summary");
  check("NAV 18.46 SOL", sol.includes("18.46") && sol.includes("SOL"), sol.replace(/\s+/g, " ").slice(0, 120));
  check("staple-sol에는 랜딩처 카드가 없다", !(await page.eval<boolean>(`Boolean(document.querySelector(".venues"))`)));
  await page.eval(`document.querySelector("#tab-deposit")?.click()`);
  await page.fill("#deposit-amount", "1");
  await page.waitFor("받을 staple-sol 미리보기", `document.querySelector(".receive__figure")?.textContent === "1.00"`);
  await page.shot("06-staple-sol.png");
  const solBefore = await outcomeText(page, ".actions");
  check("예치하기(1 SOL) 누름", await page.click("예치하기", ".actions"));
  await settle(page, "SOL 1개를 wSOL로 감싸 예치", ".actions", solBefore);

  await page.viewport(390, 844);
  check("staple-usd로 전환", await page.click("staple-usd", ".switcher"));
  await page.waitFor("staple-usd가 다시 열림", `document.querySelector("#vault-title")?.textContent === "staple-usd"`);
  const overflow = await page.eval<boolean>(`document.documentElement.scrollWidth > window.innerWidth`);
  check("휴대폰 폭(390px)에서 가로 스크롤 없음", !overflow);
  await page.shot("07-staple-usd-mobile.png");
}

async function main() {
  console.log(`RPC ${RPC_URL}, 화면 ${APP_URL}`);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const children: ChildProcess[] = [];
  const profile = mkdtempSync(join(tmpdir(), "stpl-ui-"));
  let page: Page | null = null;
  try {
    const server = spawn("yarn", ["-s", "vite", "--port", String(UI_PORT), "--strictPort"], {
      cwd: APP_DIR,
      env: { ...process.env, VITE_STPL_RPC_URL: RPC_URL, VITE_STPL_CLUSTER: "localnet" },
      stdio: "ignore",
    });
    children.push(server);
    await waitHttp(APP_URL, 30_000);
    const chrome = spawn(
      CHROME,
      ["--headless=new", `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "about:blank"],
      { stdio: "ignore" },
    );
    children.push(chrome);
    await waitHttp(`http://127.0.0.1:${DEBUG_PORT}/json/version`, 30_000);
    const targets = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()) as {
      type: string;
      webSocketDebuggerUrl: string;
    }[];
    page = await Page.open(targets.find((target) => target.type === "page")!.webSocketDebuggerUrl);
    await page.send("Page.enable");
    await page.send("Runtime.enable");
    await run(page);
  } finally {
    page?.close();
    for (const child of children.reverse()) child.kill();
    await sleep(500);
    rmSync(profile, { recursive: true, force: true });
  }
  console.log(failures === 0 ? "\n모두 통과" : `\n실패 ${failures}개`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error("중단:", error);
  process.exit(1);
});

// 트랜잭션 오류를 사람이 읽을 문장으로 바꾼다.
// 프로그램 오류 이름은 programs/staple_vault/src/error.rs와 같다.

export type Explained = {
  /** 프로그램 오류 이름(예: WeightCapExceeded). 프로그램 밖의 오류면 없다. */
  code?: string;
  title: string;
  detail: string;
  /** 시뮬레이션 또는 실행 로그(있을 때만). */
  logs?: string[];
};

const PROGRAM_ERRORS: Record<string, [string, string]> = {
  Unauthorized: ["권한 없음", "금고 관리자만 할 수 있다. 연결한 지갑이 이 금고의 관리자가 아니다."],
  TooManyAssets: ["자산 슬롯 초과", "금고 하나에 자산은 8개까지 등록한다."],
  AssetAlreadyRegistered: ["이미 등록한 자산", "같은 mint를 두 번 등록할 수 없다."],
  AssetNotRegistered: ["등록되지 않은 자산", "이 금고에 없는 자산이다."],
  ShareMintAsAsset: ["등록할 수 없는 자산", "STAPLE 지분 토큰은 자산 슬롯에 넣을 수 없다."],
  UnsupportedDecimals: ["자릿수 초과", "자산 자릿수는 18까지 받는다."],
  ZeroPrice: ["가격 0", "가격은 0보다 커야 한다."],
  InvalidWeightCap: ["비중 한도 범위", "비중 한도는 0.01%에서 100% 사이로 넣는다."],
  InvalidPriceAge: ["가격 유효 시간", "가격 유효 시간은 0초보다 커야 한다."],
  DepositsDisabled: ["예치 중지된 자산", "관리자가 이 자산의 예치를 껐다. 상환은 그대로 된다."],
  StalePrice: [
    "가격이 오래됨",
    "금고에 든 자산의 가격이 유효 시간을 넘겼다. 관리자가 가격을 갱신해야 예치가 된다. 상환은 가격을 쓰지 않아 그대로 된다.",
  ],
  ZeroAmount: ["수량 0", "0보다 큰 수량을 넣는다."],
  ZeroShares: ["예치 가치가 너무 작음", "이 수량으로는 STAPLE이 0개 나온다. 수량을 늘린다."],
  FirstDepositTooSmall: [
    "첫 예치가 너무 작음",
    "첫 예치에서 0.001 STAPLE은 잠그므로, 첫 예치는 0.001 USD보다 커야 한다.",
  ],
  DepositCapExceeded: ["예치 한도 초과", "이 예치를 받으면 금고의 이 자산 수량이 예치 한도를 넘는다. 프로그램이 거절했다."],
  WeightCapExceeded: [
    "비중 한도 초과",
    "이 예치를 받으면 이 자산이 금고 NAV에서 차지하는 비중이 한도를 넘는다. 프로그램이 거절했다.",
  ],
  SlippageExceeded: ["예상과 다른 결과", "그사이 금고 상태가 바뀌어 받을 수량이 하한보다 적다. 다시 시도한다."],
  NothingToRedeem: ["받을 자산 없음", "상환 수량이 너무 작아 어느 자산도 1단위가 되지 않는다."],
  InvalidRemainingAccounts: ["계정 목록 오류", "상환 계정 목록이 슬롯 순서와 맞지 않는다. 앱의 버그다."],
  SlotAccountMismatch: ["계정 불일치", "보낸 계정이 등록된 슬롯과 다르다. 앱의 버그다."],
  InvalidMinAmounts: ["하한 목록 오류", "자산별 최소 수량 목록의 길이가 슬롯 수와 다르다. 앱의 버그다."],
  MathOverflow: ["계산 범위 초과", "수량이 너무 커서 계산할 수 없다."],
  InsufficientBuffer: [
    "버퍼 부족",
    "금고 버퍼에 이 상환 몫이 없다. 랜딩처에서 빼는 상환(redeem_with_venues)으로 보내야 한다. 앱이 계획을 잘못 세운 경우다.",
  ],
  InsufficientLiquidity: [
    "지금은 이만큼 상환할 수 없다",
    "버퍼와 랜딩처 출금, 영수증 토큰을 모두 써도 몫이 모자란다. 몫형 랜딩처는 영수증을 넘길 수 없다. 상환 수량을 줄이거나 대출이 갚아질 때까지 기다린다.",
  ],
  VenueRateFell: [
    "랜딩처 교환비 하락",
    "랜딩처 교환비가 지금까지 본 최고값보다 낮다. 관리자가 손실을 반영(recognize_venue_loss)할 때까지 예치와 랜딩처 leg가 멈춘다. 버퍼만 쓰는 상환은 된다.",
  ],
  PositionImpaired: ["손상 표시된 포지션", "관리자가 이 랜딩처 포지션을 손상 표시했다. 그동안 예치가 멈춘다."],
  InvalidVenueStates: ["랜딩처 계정 목록 오류", "포지션마다 랜딩처 상태 계정을 하나씩 넘겨야 한다. 앱의 버그다."],
  VenueAccountMismatch: ["랜딩처 계정 불일치", "넘긴 랜딩처 계정이 등록된 포지션과 다르다. 앱의 버그다."],
  PositionNotRegistered: ["등록되지 않은 포지션", "leg가 가리키는 영수증 계정이 이 금고의 포지션이 아니다. 앱의 버그다."],
  VenueCapExceeded: ["랜딩처 비중 상한 초과", "이 배분을 받으면 랜딩처에 둔 가치가 NAV 대비 상한을 넘는다."],
  BufferBelowTarget: ["버퍼 목표 미달", "이 배분 뒤 금고에 남는 버퍼가 목표 비율보다 적다."],
  StaleRate: ["교환비가 오래됨", "랜딩처 교환비가 유효 시간을 넘겼다. 동기화한 뒤 다시 보낸다."],
  RedeemInvariantBroken: ["상환 검사 실패", "남은 보유자의 지분 1개당 보유량이 줄어드는 상환이라 프로그램이 거절했다."],
  FaucetNotMintAuthority: [
    "faucet을 열 수 없는 자산",
    "이 자산의 발행 권한이 faucet PDA가 아니다. 발행자가 따로 있는 실제 자산에는 faucet을 열 수 없다.",
  ],
};

function logsOf(error: unknown): string[] | undefined {
  const candidate = error as { logs?: unknown; transactionLogs?: unknown; error?: { logs?: unknown } };
  for (const value of [candidate?.logs, candidate?.transactionLogs]) {
    if (Array.isArray(value) && value.every((line) => typeof line === "string")) return value;
  }
  return undefined;
}

function programCode(error: unknown, logs: string[] | undefined): string | undefined {
  const anchor = error as { error?: { errorCode?: { code?: string } } };
  const fromAnchor = anchor?.error?.errorCode?.code;
  if (fromAnchor) return fromAnchor;
  for (const line of logs ?? []) {
    const match = /Error Code: (\w+)/.exec(line);
    if (match) return match[1];
  }
  const text = String((error as Error)?.message ?? "");
  const match = /Error Code: (\w+)/.exec(text);
  return match?.[1];
}

export function explainError(error: unknown): Explained {
  const logs = logsOf(error);
  const code = programCode(error, logs);
  if (code && PROGRAM_ERRORS[code]) {
    const [title, detail] = PROGRAM_ERRORS[code];
    return { code, title, detail, logs };
  }

  const message = String((error as Error)?.message ?? error ?? "");
  const name = String((error as Error)?.name ?? "");
  const all = [message, ...(logs ?? [])].join("\n");

  if (/WalletSignTransactionError|WalletSendTransactionError/.test(name) || /User rejected|rejected the request/i.test(message)) {
    return { title: "서명 거절", detail: "지갑에서 서명을 거절했다. 아무것도 보내지 않았다." };
  }
  if (/WalletNotConnected/i.test(name + message)) {
    return { title: "지갑 연결 필요", detail: "먼저 지갑을 연결한다." };
  }
  if (/no record of a prior credit|insufficient lamports|InsufficientFundsForRent|insufficient funds for rent/i.test(all)) {
    return {
      title: "SOL 부족",
      detail:
        "수수료나 계정 임대료를 낼 SOL이 없다. 로컬에서는 'SOL 2개 받기'를 누르고, devnet에서는 faucet.solana.com에서 devnet SOL을 받는다.",
      logs,
    };
  }
  if (/faucet_claim|ClaimFaucet/i.test(all) && /already in use/i.test(all)) {
    return { title: "이미 받음", detail: "이 지갑은 이 자산의 모의 토큰을 이미 받았다. faucet은 지갑마다 한 번이다.", logs };
  }
  if (/Program Tokenz|Program TokenkegQ|custom program error: 0x1\b|insufficient funds/i.test(all) && /insufficient funds|0x1\b/i.test(all)) {
    return { title: "잔액 부족", detail: "지갑에 든 토큰이 넣으려는 수량보다 적다.", logs };
  }
  if (/Failed to fetch|NetworkError|ECONNREFUSED|fetch failed/i.test(message)) {
    return {
      title: "RPC에 닿지 않음",
      detail:
        "블록체인 노드에 연결하지 못했다. 로컬이면 validator가 켜져 있는지(app/scripts/localnet.sh), devnet이면 네트워크 연결을 확인한다.",
    };
  }
  if (/Blockhash not found|block height exceeded/i.test(all)) {
    return { title: "시간 초과", detail: "트랜잭션이 제때 처리되지 않았다. 다시 시도한다.", logs };
  }
  if (/airdrop/i.test(message)) {
    return { title: "에어드롭 실패", detail: message };
  }
  return { code, title: "실행 실패", detail: message || "알 수 없는 오류", logs };
}

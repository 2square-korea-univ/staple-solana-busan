#!/usr/bin/env bash
# 웹 앱 시연용 로컬 validator를 켜고 STAPLE 프로그램과 모의 랜딩처 두 개(바스켓 데모용)를 배포한다.
# validator는 켜 둔다.
#
#   bash app/scripts/localnet.sh          시작(이미 켜져 있으면 배포만 확인)
#   bash app/scripts/localnet.sh stop     끄기
#   bash app/scripts/localnet.sh status   상태
#
# 프로그램은 validator를 켤 때 선언된 주소(declare_id, target/idl의 address)에 올린다
# (`--upgradeable-program`, `anchor test`와 같은 방식). 프로그램 키 파일이 그 주소의 키가 아니어도 된다.
# 업그레이드 권한은 이 스크립트의 배포 키라서, 빌드가 바뀌면 validator를 그대로 두고 그 자리에서 올린다.
# 금고 생성과 자산 등록은 웹 앱의 "데모 금고 만들기"·"바스켓 데모 만들기"가 한다.
#
# 환경변수
#   STPL_RPC_PORT   RPC 포트. 기본 8899 (웹소켓은 +1). 다른 validator와 겹치면 바꾼다.
#
# 먼저 `anchor build`를 해 둔다(target/deploy의 .so와 target/idl이 있어야 한다).

set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ROOT_DIR="$(cd "$APP_DIR/.." && pwd)"
cd "$ROOT_DIR"

if [ -f scripts/env.sh ]; then
  # shellcheck disable=SC1091
  source scripts/env.sh
fi

RPC_PORT="${STPL_RPC_PORT:-8899}"
RPC_URL="http://127.0.0.1:${RPC_PORT}"
STATE_DIR="$APP_DIR/.localnet/$RPC_PORT"
PID_FILE="$STATE_DIR/validator.pid"
DEPLOYER="$STATE_DIR/deployer.json"
# STAPLE과 바스켓 데모(staple-usd)의 랜딩처 두 개. 랜딩처는 로컬 모의 프로그램이다.
PROGRAMS=(staple_vault mock_ctoken_lending mock_share_lending)

listening() { lsof -iTCP:"$RPC_PORT" -sTCP:LISTEN -nP >/dev/null 2>&1; }

case "${1:-start}" in
  stop)
    if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
      kill "$(cat "$PID_FILE")"
      rm -f "$PID_FILE"
      echo "validator를 껐다 (포트 ${RPC_PORT})."
    else
      echo "이 스크립트가 켠 validator가 없다 (포트 ${RPC_PORT})."
    fi
    exit 0
    ;;
  status)
    if listening; then
      echo "RPC ${RPC_URL} 응답: $(solana cluster-version --url "$RPC_URL" 2>/dev/null || echo 없음)"
    else
      echo "포트 ${RPC_PORT}에서 듣는 validator가 없다."
    fi
    exit 0
    ;;
  start) ;;
  *)
    echo "사용법: bash app/scripts/localnet.sh [start|stop|status]" >&2
    exit 1
    ;;
esac

for tool in solana solana-keygen solana-test-validator; do
  command -v "$tool" >/dev/null || { echo "$tool 을 찾을 수 없다. README.md의 설치 절을 본다." >&2; exit 1; }
done
# IDL의 address. anchor build가 declare_id에서 쓴다.
address_of() { sed -n 's/^  "address": "\([1-9A-HJ-NP-Za-km-z]*\)",$/\1/p' "$1"; }
for name in "${PROGRAMS[@]}"; do
  [ -f "target/deploy/$name.so" ] && [ -f "target/idl/$name.json" ] || {
    echo "빌드 결과(target/deploy/$name.so, target/idl/$name.json)가 없다. 저장소 루트에서 anchor build 를 먼저 돌린다." >&2
    exit 1
  }
done
mkdir -p "$STATE_DIR"
[ -f "$DEPLOYER" ] || solana-keygen new --no-bip39-passphrase --silent --outfile "$DEPLOYER" >/dev/null
DEPLOYER_KEY="$(solana-keygen pubkey "$DEPLOYER")"
PROGRAM_ID="$(address_of target/idl/staple_vault.json)"
APP_PROGRAM_ID="$(address_of "$APP_DIR/src/idl/staple_vault.json")"
if [ -n "$APP_PROGRAM_ID" ] && [ "$APP_PROGRAM_ID" != "$PROGRAM_ID" ] && [ -z "${VITE_STPL_PROGRAM_ID:-}" ]; then
  echo "주의: 빌드한 프로그램 ${PROGRAM_ID} 와 앱 IDL 주소 ${APP_PROGRAM_ID} 가 다르다." >&2
  echo "      cd app && yarn sync-idl 로 IDL을 다시 복사하거나 VITE_STPL_PROGRAM_ID를 준다." >&2
fi

if listening; then
  echo "[1/3] 포트 ${RPC_PORT}의 validator를 그대로 쓴다"
else
  echo "[1/3] 로컬 validator 시작 (포트 ${RPC_PORT})"
  EXTRA=()
  if [ "$RPC_PORT" != "8899" ]; then
    # 기본 validator와 함께 켤 수 있게 나머지 포트도 옮긴다.
    EXTRA=(--faucet-port $((RPC_PORT + 1001)) --gossip-port $((RPC_PORT + 2))
      --dynamic-port-range "$((RPC_PORT + 10))-$((RPC_PORT + 60))")
  fi
  GENESIS=()
  for name in "${PROGRAMS[@]}"; do
    GENESIS+=(--upgradeable-program "$(address_of "target/idl/$name.json")" "target/deploy/$name.so" "$DEPLOYER_KEY")
  done
  nohup solana-test-validator --reset --quiet --ledger "$STATE_DIR/ledger" --rpc-port "$RPC_PORT" \
    "${GENESIS[@]}" ${EXTRA[@]+"${EXTRA[@]}"} >"$STATE_DIR/validator.log" 2>&1 &
  echo $! >"$PID_FILE"
  for _ in $(seq 1 60); do
    solana cluster-version --url "$RPC_URL" >/dev/null 2>&1 && break
    kill -0 "$(cat "$PID_FILE")" 2>/dev/null || { echo "validator가 시작하지 못했다. 로그: $STATE_DIR/validator.log" >&2; exit 1; }
    sleep 1
  done
  solana cluster-version --url "$RPC_URL" >/dev/null 2>&1 || { echo "validator가 60초 안에 응답하지 않았다." >&2; exit 1; }
fi
echo "      solana-test-validator $(solana cluster-version --url "$RPC_URL")"

# 배포된 프로그램이 지금 빌드와 같은지. 프로그램 데이터는 뒤가 0으로 채워질 수 있어 빌드 크기만큼만 견준다.
same_program() {
  local id="$1" so="$2"
  local dump="$STATE_DIR/deployed.so"
  solana program dump "$id" "$dump" --url "$RPC_URL" --keypair "$DEPLOYER" >/dev/null 2>&1 || return 1
  cmp -s -n "$(wc -c <"$so" | tr -d ' ')" "$dump" "$so"
  local result=$?
  rm -f "$dump"
  return $result
}

# 빌드와 다르면 그 자리에서 올린다(업그레이드 권한은 배포 키). 프로그램이 없으면 프로그램 키 파일이
# 선언된 주소의 키일 때만 새로 배포한다. 다른 도구가 켠 validator라 업그레이드 권한이 없으면 다시 켜야 한다.
deploy() {
  local name="$1"
  local so="target/deploy/$name.so" keypair="target/deploy/$name-keypair.json"
  local id
  id="$(address_of "target/idl/$name.json")"
  if solana program show "$id" --url "$RPC_URL" --keypair "$DEPLOYER" >/dev/null 2>&1; then
    if same_program "$id" "$so"; then
      echo "      $name 이미 올라 있다 (지금 빌드와 같다)"
      return
    fi
    local target="$id"
  elif [ -f "$keypair" ] && [ "$(solana-keygen pubkey "$keypair")" = "$id" ]; then
    local target="$keypair"
  else
    echo "$name($id)이 이 validator에 없고 그 주소의 키도 없다. 이 스크립트로 validator를 다시 켠다:" >&2
    echo "  STPL_RPC_PORT=${RPC_PORT} bash app/scripts/localnet.sh stop && STPL_RPC_PORT=${RPC_PORT} bash app/scripts/localnet.sh" >&2
    exit 1
  fi
  # 배포 중에는 버퍼와 프로그램 데이터 임대료를 함께 맡긴다(STAPLE은 8 SOL쯤). 프로그램마다 넉넉히 받는다.
  solana airdrop 10 --url "$RPC_URL" --keypair "$DEPLOYER" >/dev/null
  # 버퍼 계정 키를 파일로 넘긴다. 넘기지 않으면 CLI가 임시 키의 복구 문구를 화면에 찍는다.
  local buffer="$STATE_DIR/buffer.json"
  rm -f "$buffer"
  solana-keygen new --no-bip39-passphrase --silent --outfile "$buffer" >/dev/null
  solana program deploy --url "$RPC_URL" --keypair "$DEPLOYER" --upgrade-authority "$DEPLOYER" \
    --buffer "$buffer" --program-id "$target" "$so" >/dev/null
  rm -f "$buffer"
  echo "      $name 올렸다 ($(wc -c <"$so" | tr -d ' ') 바이트)"
}

echo "[2/3] 프로그램 확인 (${PROGRAM_ID})"
for name in "${PROGRAMS[@]}"; do
  deploy "$name"
done

echo "[3/3] 준비 끝"
echo "      RPC        ${RPC_URL}"
echo "      프로그램   ${PROGRAM_ID}"
if [ "$RPC_PORT" = "8899" ]; then
  echo "      앱 실행    cd app && yarn dev   →  http://localhost:5173"
else
  echo "      앱 실행    cd app && VITE_STPL_RPC_URL=${RPC_URL} yarn dev"
fi
if [ "$RPC_PORT" = "8899" ]; then
  echo "      끄기       bash app/scripts/localnet.sh stop"
else
  echo "      끄기       STPL_RPC_PORT=${RPC_PORT} bash app/scripts/localnet.sh stop"
fi

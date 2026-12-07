#!/usr/bin/env bash
# 웹 앱 시연용 로컬 validator를 켜고 STAPLE 프로그램을 배포한다. validator는 켜 둔다.
#
#   bash app/scripts/localnet.sh          시작(이미 켜져 있으면 배포만 확인)
#   bash app/scripts/localnet.sh stop     끄기
#   bash app/scripts/localnet.sh status   상태
#
# 배포 명령은 scripts/demo-local.sh와 같다(`solana program deploy`, 버퍼 키를 파일로 넘김).
# 금고 생성과 자산 등록은 웹 앱의 "데모 금고 만들기"가 지갑 서명으로 한다.
#
# 환경변수
#   STPL_RPC_PORT   RPC 포트. 기본 8899 (웹소켓은 +1). 다른 validator와 겹치면 바꾼다.
#
# 먼저 `anchor build`를 해 둔다(target/deploy/staple_vault.so와 프로그램 키가 있어야 한다).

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
PROGRAM_SO="target/deploy/staple_vault.so"
PROGRAM_KEYPAIR="target/deploy/staple_vault-keypair.json"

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
[ -f "$PROGRAM_SO" ] && [ -f "$PROGRAM_KEYPAIR" ] || {
  echo "빌드 결과가 없다. 저장소 루트에서 anchor build 를 먼저 돌린다." >&2
  exit 1
}
mkdir -p "$STATE_DIR"
PROGRAM_ID="$(solana-keygen pubkey "$PROGRAM_KEYPAIR")"
APP_PROGRAM_ID="$(sed -n 's/^  "address": "\([1-9A-HJ-NP-Za-km-z]*\)",$/\1/p' "$APP_DIR/src/idl/staple_vault.json")"
if [ -n "$APP_PROGRAM_ID" ] && [ "$APP_PROGRAM_ID" != "$PROGRAM_ID" ] && [ -z "${VITE_STPL_PROGRAM_ID:-}" ]; then
  echo "주의: 배포할 프로그램 ${PROGRAM_ID} 와 앱 IDL 주소 ${APP_PROGRAM_ID} 가 다르다." >&2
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
  nohup solana-test-validator --reset --quiet --ledger "$STATE_DIR/ledger" --rpc-port "$RPC_PORT" \
    ${EXTRA[@]+"${EXTRA[@]}"} >"$STATE_DIR/validator.log" 2>&1 &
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
  local dump="$STATE_DIR/deployed.so"
  solana program dump "$PROGRAM_ID" "$dump" --url "$RPC_URL" >/dev/null 2>&1 || return 1
  cmp -s -n "$(wc -c <"$PROGRAM_SO" | tr -d ' ')" "$dump" "$PROGRAM_SO"
  local result=$?
  rm -f "$dump"
  return $result
}

echo "[2/3] 프로그램 배포 확인 (${PROGRAM_ID})"
if solana program show "$PROGRAM_ID" --url "$RPC_URL" >/dev/null 2>&1 && same_program; then
  echo "      이미 배포돼 있다 (지금 빌드와 같다)"
else
  [ -f "$DEPLOYER" ] || solana-keygen new --no-bip39-passphrase --silent --outfile "$DEPLOYER" >/dev/null
  solana airdrop 10 --url "$RPC_URL" --keypair "$DEPLOYER" >/dev/null
  # 버퍼 계정 키를 파일로 넘긴다. 넘기지 않으면 CLI가 임시 키의 복구 문구를 화면에 찍는다.
  BUFFER_KEYPAIR="$STATE_DIR/buffer.json"
  rm -f "$BUFFER_KEYPAIR"
  solana-keygen new --no-bip39-passphrase --silent --outfile "$BUFFER_KEYPAIR" >/dev/null
  solana program deploy --url "$RPC_URL" --keypair "$DEPLOYER" \
    --buffer "$BUFFER_KEYPAIR" --program-id "$PROGRAM_KEYPAIR" "$PROGRAM_SO" >/dev/null
  rm -f "$BUFFER_KEYPAIR"
  echo "      배포했다 ($(wc -c <"$PROGRAM_SO" | tr -d ' ') 바이트)"
fi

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

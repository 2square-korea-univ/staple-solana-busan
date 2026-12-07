#!/usr/bin/env bash
# 데모 영상 녹화용 시연을 한 번에 돌린다. 장면 순서는 hackathon/demo-video-script.md와 같다.
#
#   bash scripts/record-demo.sh
#
# 준비 단계 (녹화하지 않는 부분): 도구와 포트 확인 → 의존성 → anchor build → 테스트
# 녹화 단계: validator 시작 → 배포 → 자산 발행 → 금고 → 예치 → NAV → 한도 거절 →
#            가격 갱신 → 상환 → 권한 거절 → 테스트 결과 → 다음 단계 → 정리
#
# 환경변수
#   STPL_REC_PAUSE=4       장면 사이에 멈추는 초. `script`로 주면 대본의 장면 길이를 따른다(합계 약 3분)
#   STPL_REC_ENTER=1       장면마다 Enter를 기다린다
#   STPL_REC_TESTS=0       준비 단계의 테스트를 건너뛴다. 테스트 결과 장면도 빠진다
#   STPL_REC_AUTOSTART=1   준비가 끝나면 Enter를 기다리지 않고 바로 시작한다
#   STPL_REC_CLEAR=0       장면이 바뀔 때 화면을 지우지 않는다
#   NO_COLOR=1             색을 쓰지 않는다
#
# 지갑과 원장은 임시 폴더에 만들고 끝나면 지운다. 키 파일 내용은 화면에 찍지 않는다.
# hackathon/demo-log.md는 건드리지 않는다(그 파일은 scripts/demo-local.sh가 쓴다).

set -euo pipefail

cd "$(dirname "$0")/.."

case "${1:-}" in
  -h | --help)
    awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"
    exit 0
    ;;
esac

# scripts/record-demo.ts와 Anchor.toml의 [test.validator]가 쓰는 포트와 같아야 한다.
RPC_PORT=8899
FAUCET_PORT=9900
GOSSIP_PORT=8801
MARK="stpl-record-demo"
TMP_BASE="${TMPDIR:-/tmp}"
TMP_BASE="${TMP_BASE%/}"
FAIL_LOG="${TMP_BASE}/${MARK}-last-failure.log"
PAUSE="${STPL_REC_PAUSE:-4}"
RUN_TESTS="${STPL_REC_TESTS:-1}"
WORK_DIR=""

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  GREEN=$'\033[32m' RED=$'\033[31m' DIM=$'\033[2m' RESET=$'\033[0m'
else
  GREEN="" RED="" DIM="" RESET=""
fi

fail() {
  printf '%s\n' "${RED}중단:${RESET} $*" >&2
  exit 1
}

step() { printf '  %s %s ' "${DIM}[$1]${RESET}" "$2"; }
passed() { printf '%s\n' "${GREEN}ok${RESET}${1:+ ${DIM}($1)${RESET}}"; }

# 긴 출력은 로그 파일로 보낸다. 실패하면 마지막 줄만 보여 주고 로그를 남긴다.
run_hidden() {
  local log="$1"
  shift
  if ! "$@" >"$log" 2>&1; then
    printf '%s\n' "${RED}실패${RESET}"
    tail -n 25 "$log" >&2
    cp "$log" "$FAIL_LOG" 2>/dev/null || true
    fail "$1 이(가) 실패했다. 전체 로그: $FAIL_LOG"
  fi
}

stop_process() {
  local pid="$1"
  kill "$pid" 2>/dev/null || return 0
  for _ in $(seq 1 50); do
    kill -0 "$pid" 2>/dev/null || return 0
    sleep 0.2
  done
  kill -9 "$pid" 2>/dev/null || true
}

# 이 스크립트가 만든 임시 폴더만 지운다.
remove_work_dir() {
  case "$1" in
    "${TMP_BASE}/${MARK}".??????) rm -rf -- "$1" ;;
  esac
}

cleanup() {
  local code=$?
  trap - EXIT INT TERM
  if [ -n "$WORK_DIR" ]; then
    # 장면 실행기가 끄지 못하고 죽었을 때를 대비한다. 다른 프로세스가 같은 PID를 받았을 수
    # 있으므로, 명령줄에 이 실행의 임시 폴더가 들어 있을 때만 끈다.
    if [ -f "$WORK_DIR/validator.pid" ]; then
      local pid
      pid="$(cat "$WORK_DIR/validator.pid")"
      if ps -o command= -p "$pid" 2>/dev/null | grep -qF "$WORK_DIR"; then
        stop_process "$pid"
      fi
    fi
    remove_work_dir "$WORK_DIR"
    if [ "$code" -eq 0 ]; then
      printf '  %s %s%s\n' "${GREEN}✔${RESET}" "정리                    " "임시 지갑과 원장 삭제"
    fi
  fi
  exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# 포트를 쓰는 프로세스가 이 스크립트의 지난 실행이 남긴 validator면 끄고, 아니면 건드리지 않고 멈춘다.
port_owner() {
  if [ "$1" = "udp" ]; then
    lsof -nP -iUDP:"$2" -t 2>/dev/null | head -n 1 || true
  else
    lsof -nP -iTCP:"$2" -sTCP:LISTEN -t 2>/dev/null | head -n 1 || true
  fi
}

free_port() {
  local protocol="$1" port="$2" pid command leftover
  pid="$(port_owner "$protocol" "$port")"
  [ -n "$pid" ] || return 0
  command="$(ps -o command= -p "$pid" 2>/dev/null || true)"
  case "$command" in
    *solana-test-validator*"/${MARK}."*)
      printf '%s' "${DIM}지난 녹화 실행이 남긴 validator(PID ${pid})를 끈다${RESET} "
      stop_process "$pid"
      leftover="$(printf '%s\n' "$command" | sed -n "s|.*--ledger \([^ ]*/${MARK}\.[A-Za-z0-9]*\)/ledger.*|\1|p")"
      [ -z "$leftover" ] || remove_work_dir "$leftover"
      ;;
    *)
      printf '%s\n' "${RED}사용 중${RESET}"
      fail "${protocol} 포트 ${port}를 PID ${pid} ($(basename "${command%% *}"))가 쓰고 있다. 이 스크립트가 띄운 것이 아니라서 끄지 않는다.
      그 프로그램을 직접 끈 뒤 다시 실행한다:  kill ${pid}"
      ;;
  esac
}

wait_port_free() {
  for _ in $(seq 1 75); do
    [ -n "$(port_owner "$1" "$2")" ] || return 0
    sleep 0.2
  done
  fail "$1 포트 $2이(가) 15초 안에 비지 않았다"
}

case "$PAUSE" in
  script) ;;
  "" | *[!0-9.]*) fail "STPL_REC_PAUSE는 초(숫자)이거나 script여야 한다: '$PAUSE'" ;;
esac

echo
echo "STAPLE 금고 녹화용 시연 — 준비 (이 부분은 녹화하지 않는다)"

# Anchor CLI가 입력을 기다리며 멈추지 않게 한다.
export NO_DNA=1

step "1/5" "도구 확인"
if ! command -v anchor >/dev/null 2>&1 || ! command -v solana >/dev/null 2>&1 || ! command -v cargo >/dev/null 2>&1; then
  # shellcheck disable=SC1091
  . scripts/env.sh
fi
for tool in solana solana-keygen solana-test-validator anchor cargo node lsof; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo
    fail "$tool 을(를) 찾을 수 없다. README.md의 설치 절을 본다"
  }
done
passed "$(solana --version | awk '{print $1, $2}'), $(anchor --version), node $(node --version)"

step "2/5" "포트 확인"
free_port tcp "$RPC_PORT"
free_port tcp "$((RPC_PORT + 1))"
free_port tcp "$FAUCET_PORT"
free_port tcp "$GOSSIP_PORT"
free_port udp "$GOSSIP_PORT"
passed "${RPC_PORT}, $((RPC_PORT + 1)), ${FAUCET_PORT}, ${GOSSIP_PORT} 비어 있음"

WORK_DIR="$(mktemp -d "${TMP_BASE}/${MARK}.XXXXXX")"
WALLET="${WORK_DIR}/wallet.json"
solana-keygen new --no-bip39-passphrase --silent --outfile "$WALLET" >/dev/null
solana-keygen new --no-bip39-passphrase --silent --outfile "${WORK_DIR}/buffer.json" >/dev/null

step "3/5" "의존성 확인"
if [ ! -x node_modules/.bin/ts-node ]; then
  command -v yarn >/dev/null 2>&1 || {
    echo
    fail "yarn 을 찾을 수 없다. README.md의 설치 절을 본다"
  }
  run_hidden "${WORK_DIR}/install.log" yarn install --frozen-lockfile
  passed "yarn install"
else
  passed
fi

step "4/5" "프로그램 빌드 (anchor build)"
SECONDS=0
run_hidden "${WORK_DIR}/build.log" anchor build
DECLARED_ID="$(node -e 'process.stdout.write(require("./target/idl/staple_vault.json").address)')"
KEY_ID="$(solana-keygen pubkey target/deploy/staple_vault-keypair.json)"
if [ "$DECLARED_ID" != "$KEY_ID" ]; then
  printf '%s\n' "${RED}프로그램 ID 불일치${RESET}"
  fail "소스에 적힌 프로그램 ID(${DECLARED_ID})와 프로그램 키의 주소(${KEY_ID})가 다르다.
      새로 클론한 저장소라면 아래를 돌린 뒤 다시 실행한다 (README.md의 '빌드, 테스트, 시연'):
        anchor keys sync && anchor build"
fi
passed "${SECONDS}초, 프로그램 ID ${DECLARED_ID}"

step "5/5" "테스트"
if [ "$RUN_TESTS" = "0" ]; then
  printf '%s\n' "${DIM}건너뜀 (STPL_REC_TESTS=0). 테스트 결과 장면이 빠진다${RESET}"
else
  printf '%s' "${DIM}통합 테스트는 1분쯤 걸린다 ${RESET}"
  SECONDS=0
  run_hidden "${WORK_DIR}/itest.log" anchor test --validator legacy --skip-build --provider.wallet "$WALLET"
  run_hidden "${WORK_DIR}/utest.log" cargo test -p staple_vault --lib
  ITEST_LINE="$(grep -E '^[[:space:]]*[0-9]+ passing' "${WORK_DIR}/itest.log" | tail -n 1 | sed 's/^[[:space:]]*//' || true)"
  UTEST_LINE="$(grep -E '^test result: ok\.' "${WORK_DIR}/utest.log" | tail -n 1 | sed -E 's/^test result: //; s/; [0-9]+ ignored.*//' || true)"
  if [ -z "$ITEST_LINE" ] || [ -z "$UTEST_LINE" ] || grep -qE '^[[:space:]]*[0-9]+ failing' "${WORK_DIR}/itest.log"; then
    printf '%s\n' "${RED}결과를 읽지 못함${RESET}"
    cat "${WORK_DIR}/itest.log" "${WORK_DIR}/utest.log" >"$FAIL_LOG" 2>/dev/null || true
    fail "테스트 결과 줄을 찾지 못했다. 전체 로그: $FAIL_LOG"
  fi
  printf '%s\n%s\n' "$ITEST_LINE" "$UTEST_LINE" >"${WORK_DIR}/tests.txt"
  passed "${SECONDS}초, 통합 ${ITEST_LINE}, 단위 ${UTEST_LINE}"
  # anchor test가 띄운 validator가 포트를 놓을 때까지 기다린다.
  wait_port_free tcp "$RPC_PORT"
  wait_port_free tcp "$FAUCET_PORT"
  wait_port_free udp "$GOSSIP_PORT"
fi

STPL_REC_WORK_DIR="$WORK_DIR" STPL_REC_PAUSE="$PAUSE" \
  ./node_modules/.bin/ts-node -P tsconfig.json scripts/record-demo.ts

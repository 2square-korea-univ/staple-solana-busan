#!/usr/bin/env bash
# 로컬 validator에서 STAPLE 금고 시연을 처음부터 끝까지 돌린다.
#
#   1. solana-test-validator를 빈 원장으로 띄운다
#   2. 쓰고 버릴 지갑을 만들고 로컬 SOL을 받는다
#   3. 프로그램을 배포한다 (devnet에 올릴 때와 같은 `solana program deploy`)
#   4. scripts/demo.ts를 돌린다
#   5. validator를 끈다 (STPL_KEEP_VALIDATOR=1이면 켜 둔다)
#
# 먼저 `anchor build`와 `yarn install`을 해 둔다.
# 영상 녹화용으로 단계마다 멈추려면 STPL_DEMO_PAUSE=1을 붙인다.

set -euo pipefail

cd "$(dirname "$0")/.."

RPC_PORT=8899
RPC_URL="http://127.0.0.1:${RPC_PORT}"
PROGRAM_SO="target/deploy/staple_vault.so"
PROGRAM_KEYPAIR="target/deploy/staple_vault-keypair.json"

for tool in solana solana-keygen solana-test-validator yarn; do
  command -v "$tool" >/dev/null || { echo "$tool 을 찾을 수 없다. README.md의 설치 절을 본다." >&2; exit 1; }
done
[ -f "$PROGRAM_SO" ] && [ -f "$PROGRAM_KEYPAIR" ] || { echo "빌드 결과가 없다. 먼저 anchor build 를 돌린다." >&2; exit 1; }
if lsof -iTCP:"$RPC_PORT" -sTCP:LISTEN -nP >/dev/null 2>&1; then
  echo "포트 ${RPC_PORT}를 이미 쓰고 있다. 다른 validator를 끄고 다시 돌린다." >&2
  exit 1
fi

WORK_DIR="$(mktemp -d)"
WALLET="${WORK_DIR}/demo-wallet.json"
VALIDATOR_PID=""

cleanup() {
  if [ -n "$VALIDATOR_PID" ] && [ "${STPL_KEEP_VALIDATOR:-0}" != "1" ]; then
    kill "$VALIDATOR_PID" 2>/dev/null || true
    wait "$VALIDATOR_PID" 2>/dev/null || true
    rm -rf "$WORK_DIR"
  fi
}
trap cleanup EXIT

echo "[1/4] 로컬 validator 시작"
# gossip을 기본값(8000)에 두면 같은 컴퓨터의 다른 validator와 겹쳐 시작하지 못한다.
# Anchor.toml의 [test.validator]와 같은 값을 쓴다.
solana-test-validator --reset --quiet --ledger "${WORK_DIR}/ledger" --rpc-port "$RPC_PORT" \
  --gossip-port 8801 --dynamic-port-range 8802-8852 \
  >"${WORK_DIR}/validator.log" 2>&1 &
VALIDATOR_PID=$!

ready=0
for _ in $(seq 1 60); do
  if solana cluster-version --url "$RPC_URL" >/dev/null 2>&1; then
    ready=1
    break
  fi
  if ! kill -0 "$VALIDATOR_PID" 2>/dev/null; then
    echo "validator가 시작하지 못했다. 로그: ${WORK_DIR}/validator.log" >&2
    exit 1
  fi
  sleep 1
done
[ "$ready" = "1" ] || { echo "validator가 60초 안에 응답하지 않았다." >&2; exit 1; }
echo "      solana-test-validator $(solana cluster-version --url "$RPC_URL")"

echo "[2/4] 시연 지갑 생성과 로컬 SOL 지급"
solana-keygen new --no-bip39-passphrase --silent --outfile "$WALLET" >/dev/null
solana airdrop 100 --url "$RPC_URL" --keypair "$WALLET" >/dev/null
BALANCE_BEFORE="$(solana balance --url "$RPC_URL" --keypair "$WALLET")"
echo "      지갑 $(solana-keygen pubkey "$WALLET"), 잔액 ${BALANCE_BEFORE}"

echo "[3/4] 프로그램 배포"
# 버퍼 계정 키를 파일로 넘긴다. 넘기지 않으면 CLI가 임시 키의 복구 문구를 화면에 찍는다.
BUFFER_KEYPAIR="${WORK_DIR}/buffer.json"
solana-keygen new --no-bip39-passphrase --silent --outfile "$BUFFER_KEYPAIR" >/dev/null
solana program deploy --url "$RPC_URL" --keypair "$WALLET" \
  --buffer "$BUFFER_KEYPAIR" --program-id "$PROGRAM_KEYPAIR" "$PROGRAM_SO"
BALANCE_AFTER="$(solana balance --url "$RPC_URL" --keypair "$WALLET")"
echo "      배포 뒤 잔액 ${BALANCE_AFTER} (배포 전 ${BALANCE_BEFORE})"
echo "      프로그램 크기 $(wc -c <"$PROGRAM_SO" | tr -d ' ') 바이트"

echo "[4/4] 시연 실행"
STPL_RPC_URL="$RPC_URL" STPL_WALLET="$WALLET" yarn --silent demo

if [ "${STPL_KEEP_VALIDATOR:-0}" = "1" ]; then
  echo
  echo "validator를 켜 두었다 (PID ${VALIDATOR_PID}). 트랜잭션은 아래 주소에서 볼 수 있다."
  echo "  https://explorer.solana.com/?cluster=custom&customUrl=http%3A%2F%2F127.0.0.1%3A${RPC_PORT}"
  echo "끄려면: kill ${VALIDATOR_PID}"
fi

#!/usr/bin/env bash
# STAPLE 프로그램을 devnet에 배포한다(이미 있으면 같은 주소에 업그레이드). 키 파일 내용은 출력하지 않는다.
#
#   bash app/scripts/devnet-deploy.sh
#
# 환경변수
#   STPL_DEVNET_KEYPAIR   배포 지갑. 수수료를 내고 업그레이드 권한을 갖는다.
#                         기본 ~/.config/solana/stpl-hackathon/devnet-admin.json
#   STPL_PROGRAM_KEYPAIR  프로그램 키. 기본 ~/.config/solana/stpl-hackathon/staple_vault-program-keypair.json
#   STPL_RPC_URL          기본 https://api.devnet.solana.com
#
# 먼저 저장소 루트에서 `anchor build`를 한다. 배포가 중간에 끊기면 같은 명령을 다시 돌린다.
# 버퍼 키를 app/.devnet/에 남겨 두므로 이미 쓴 부분부터 이어 간다.

set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ROOT_DIR="$(cd "$APP_DIR/.." && pwd)"
cd "$ROOT_DIR"
if [ -f scripts/env.sh ]; then
  # shellcheck disable=SC1091
  source scripts/env.sh >/dev/null
fi

KEYPAIR="${STPL_DEVNET_KEYPAIR:-$HOME/.config/solana/stpl-hackathon/devnet-admin.json}"
PROGRAM_KEYPAIR="${STPL_PROGRAM_KEYPAIR:-$HOME/.config/solana/stpl-hackathon/staple_vault-program-keypair.json}"
RPC_URL="${STPL_RPC_URL:-https://api.devnet.solana.com}"
PROGRAM_SO="target/deploy/staple_vault.so"
STATE_DIR="$APP_DIR/.devnet"
BUFFER_KEYPAIR="$STATE_DIR/buffer.json"

for file in "$KEYPAIR" "$PROGRAM_KEYPAIR" "$PROGRAM_SO"; do
  [ -f "$file" ] || { echo "없다: $file" >&2; exit 1; }
done

PROGRAM_ID="$(solana-keygen pubkey "$PROGRAM_KEYPAIR")"
DEPLOYER="$(solana-keygen pubkey "$KEYPAIR")"
APP_PROGRAM_ID="$(sed -n 's/^  "address": "\([1-9A-HJ-NP-Za-km-z]*\)",$/\1/p' "$APP_DIR/src/idl/staple_vault.json")"
if [ "$APP_PROGRAM_ID" != "$PROGRAM_ID" ]; then
  echo "프로그램 키 ${PROGRAM_ID} 와 앱 IDL 주소 ${APP_PROGRAM_ID} 가 다르다. 배포하지 않는다." >&2
  exit 1
fi

SIZE="$(wc -c <"$PROGRAM_SO" | tr -d ' ')"
BALANCE="$(solana balance "$DEPLOYER" --url "$RPC_URL" | awk '{print $1}')"
RENT="$(solana rent "$SIZE" | awk '/Rent-exempt minimum/ {print $3}')"
echo "배포 지갑   ${DEPLOYER} (잔액 ${BALANCE} SOL)"
echo "프로그램    ${PROGRAM_ID} (${SIZE} 바이트, 임대료 약 ${RENT} SOL)"
echo "RPC         ${RPC_URL}"

mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR"
if [ ! -f "$BUFFER_KEYPAIR" ]; then
  # 버퍼 키를 파일로 넘긴다. 넘기지 않으면 CLI가 임시 키의 복구 문구를 화면에 찍는다.
  solana-keygen new --no-bip39-passphrase --silent --outfile "$BUFFER_KEYPAIR" >/dev/null
  chmod 600 "$BUFFER_KEYPAIR"
fi

solana program deploy \
  --url "$RPC_URL" \
  --keypair "$KEYPAIR" \
  --program-id "$PROGRAM_KEYPAIR" \
  --buffer "$BUFFER_KEYPAIR" \
  --use-rpc \
  --max-sign-attempts 20 \
  --with-compute-unit-price 10000 \
  "$PROGRAM_SO"

rm -f "$BUFFER_KEYPAIR"
echo "배포 끝. 남은 잔액 $(solana balance "$DEPLOYER" --url "$RPC_URL")"
solana program show "$PROGRAM_ID" --url "$RPC_URL"

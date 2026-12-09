#!/usr/bin/env bash
# STAPLE 프로그램(또는 모의 랜딩처)을 devnet에 배포한다. 이미 있으면 같은 주소에 업그레이드한다.
# 키 파일 내용은 출력하지 않는다.
#
#   bash app/scripts/devnet-deploy.sh                                       # staple_vault
#   STPL_PROGRAM=mock_ctoken_lending bash app/scripts/devnet-deploy.sh      # 모의 랜딩처(cToken형)
#   STPL_PROGRAM=mock_share_lending bash app/scripts/devnet-deploy.sh       # 모의 랜딩처(몫형)
#
# 환경변수
#   STPL_PROGRAM          배포할 프로그램 이름(target/deploy/<이름>.so). 기본 staple_vault
#   STPL_DEVNET_KEYPAIR   배포 지갑. 수수료를 내고 업그레이드 권한을 갖는다.
#                         기본 ~/.config/solana/stpl-hackathon/devnet-admin.json
#   STPL_PROGRAM_KEYPAIR  프로그램 키. 기본은 staple_vault이면
#                         ~/.config/solana/stpl-hackathon/staple_vault-program-keypair.json,
#                         모의 랜딩처면 target/deploy/<이름>-keypair.json(선언된 주소와 같은 키)
#   STPL_RPC_URL          기본 https://api.devnet.solana.com
#   STPL_DEPLOY_USE_RPC   1이면 쓰기 트랜잭션을 RPC로 보낸다. 기본은 리더 노드로 바로 보낸다(TPU).
#                         공개 devnet RPC는 초당 요청 수를 제한해서 RPC로 보내면 재시도 한도에 자주 걸린다.
#
# 먼저 저장소 루트에서 `anchor build`를 한다. 배포가 중간에 끊기면 같은 명령을 다시 돌린다.
# 버퍼 키를 app/.devnet/에 남겨 두므로 이미 쓴 부분부터 이어 간다.
#
# 비용. 처음 배포는 programdata 계정을 프로그램 크기에 딱 맞춘다(--max-len). 예전 CLI의 기본값(2배)이면
# 임대료도 두 배다. 업그레이드는 새 프로그램이 더 크면 CLI가 programdata를 그만큼 늘린다(자동 extend).
# 버퍼(37 + 크기 바이트) 임대료는 배포 마지막 단계에서 배포 지갑으로 돌아오지만 그때까지는 잔액에서 빠진다.
#   처음 배포: 남는 비용 = programdata(45 + 크기) + program(36) 임대료 + 수수료
#   업그레이드: 남는 비용 = 늘어난 바이트의 임대료 + 수수료
# 잔액이 (버퍼 임대료 + 남는 비용)보다 적으면 버퍼를 만들기 전에 멈춘다. 임대료는 클러스터마다 다르므로 RPC에 묻는다.

set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ROOT_DIR="$(cd "$APP_DIR/.." && pwd)"
cd "$ROOT_DIR"
if [ -f scripts/env.sh ]; then
  # shellcheck disable=SC1091
  source scripts/env.sh >/dev/null
fi

NAME="${STPL_PROGRAM:-staple_vault}"
KEYPAIR="${STPL_DEVNET_KEYPAIR:-$HOME/.config/solana/stpl-hackathon/devnet-admin.json}"
if [ "$NAME" = "staple_vault" ]; then
  DEFAULT_PROGRAM_KEYPAIR="$HOME/.config/solana/stpl-hackathon/staple_vault-program-keypair.json"
else
  DEFAULT_PROGRAM_KEYPAIR="target/deploy/${NAME}-keypair.json"
fi
PROGRAM_KEYPAIR="${STPL_PROGRAM_KEYPAIR:-$DEFAULT_PROGRAM_KEYPAIR}"
RPC_URL="${STPL_RPC_URL:-https://api.devnet.solana.com}"
PROGRAM_SO="target/deploy/${NAME}.so"
STATE_DIR="$APP_DIR/.devnet"
BUFFER_KEYPAIR="$STATE_DIR/buffer-${NAME}.json"

for file in "$KEYPAIR" "$PROGRAM_KEYPAIR" "$PROGRAM_SO"; do
  [ -f "$file" ] || { echo "없다: $file" >&2; exit 1; }
done

PROGRAM_ID="$(solana-keygen pubkey "$PROGRAM_KEYPAIR")"
DEPLOYER="$(solana-keygen pubkey "$KEYPAIR")"
APP_PROGRAM_ID="$(sed -n 's/^  "address": "\([1-9A-HJ-NP-Za-km-z]*\)",$/\1/p' "$APP_DIR/src/idl/${NAME}.json")"
if [ "$APP_PROGRAM_ID" != "$PROGRAM_ID" ]; then
  echo "프로그램 키 ${PROGRAM_ID} 와 앱 IDL 주소 ${APP_PROGRAM_ID} 가 다르다. 배포하지 않는다." >&2
  exit 1
fi

lamports_rent() { solana rent "$1" --url "$RPC_URL" --lamports | awk '/Rent-exempt minimum/ {print $3}'; }
sol() { awk -v l="$1" 'BEGIN { printf "%.9f", l / 1e9 }'; }

SIZE="$(wc -c <"$PROGRAM_SO" | tr -d ' ')"
BALANCE="$(solana balance "$DEPLOYER" --url "$RPC_URL" --lamports | awk '{print $1}')"
BUFFER_RENT="$(lamports_rent $((SIZE + 37)))"
FEE_MARGIN=$(((SIZE / 1000 + 50) * 20000)) # 쓰기 트랜잭션(1KB씩)마다 기본 수수료, 우선 수수료, 재전송 여유를 2만 lamports로 잡는다.
CURRENT="$(solana program show "$PROGRAM_ID" --url "$RPC_URL" --keypair "$KEYPAIR" 2>/dev/null | awk '/Data Length:/ {print $3}' || true)"
MAX_LEN_OPTS=()
if [ -n "$CURRENT" ]; then
  # 업그레이드. 더 커진 만큼만 programdata를 늘린다.
  GROWTH=0
  if [ "$SIZE" -gt "$CURRENT" ]; then
    GROWTH=$(($(lamports_rent $((SIZE + 45))) - $(lamports_rent $((CURRENT + 45)))))
  fi
  KEEP=$((GROWTH + FEE_MARGIN))
  echo "업그레이드  지금 ${CURRENT} 바이트 → ${SIZE} 바이트 (늘어난 임대료 $(sol "$GROWTH") SOL)"
else
  PROGRAMDATA_RENT="$(lamports_rent $((SIZE + 45)))"
  PROGRAM_RENT="$(lamports_rent 36)"
  KEEP=$((PROGRAMDATA_RENT + PROGRAM_RENT + FEE_MARGIN))
  MAX_LEN_OPTS=(--max-len "$SIZE")
  echo "처음 배포   programdata $(sol "$PROGRAMDATA_RENT") SOL, program $(sol "$PROGRAM_RENT") SOL"
fi
NEED=$((BUFFER_RENT + KEEP))
echo "배포 지갑   ${DEPLOYER} (잔액 $(sol "$BALANCE") SOL)"
echo "프로그램    ${NAME} ${PROGRAM_ID} (${SIZE} 바이트)"
echo "남는 비용   약 $(sol "$KEEP") SOL (수수료 여유 $(sol "$FEE_MARGIN") 포함)"
echo "필요 잔액   약 $(sol "$NEED") SOL (버퍼 임대료 $(sol "$BUFFER_RENT")는 끝나면 돌아온다)"
echo "RPC         ${RPC_URL}"

mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR"
AVAILABLE="$BALANCE"
if [ -f "$BUFFER_KEYPAIR" ]; then
  # 이어 가는 배포. 버퍼에 이미 들어간 임대료도 마지막 단계에서 쓸 수 있다.
  BUFFER_BALANCE="$(solana balance "$(solana-keygen pubkey "$BUFFER_KEYPAIR")" --url "$RPC_URL" --lamports 2>/dev/null | awk '{print $1}')"
  AVAILABLE=$((BALANCE + ${BUFFER_BALANCE:-0}))
fi
if [ "$AVAILABLE" -lt "$NEED" ]; then
  echo "잔액이 모자라 배포하지 않는다. $(sol $((NEED - AVAILABLE))) SOL이 더 필요하다." >&2
  exit 1
fi
if [ ! -f "$BUFFER_KEYPAIR" ]; then
  # 버퍼 키를 파일로 넘긴다. 넘기지 않으면 CLI가 임시 키의 복구 문구를 화면에 찍는다.
  solana-keygen new --no-bip39-passphrase --silent --outfile "$BUFFER_KEYPAIR" >/dev/null
  chmod 600 "$BUFFER_KEYPAIR"
fi

SEND_OPTS=()
if [ "${STPL_DEPLOY_USE_RPC:-0}" = "1" ]; then SEND_OPTS+=(--use-rpc); fi

on_fail() {
  echo "배포가 끝나지 않았다. 같은 명령을 다시 돌리면 이어 간다." >&2
  echo "그만두려면 버퍼를 닫아 임대료를 돌려받는다:" >&2
  echo "  solana program close $(solana-keygen pubkey "$BUFFER_KEYPAIR") --url $RPC_URL --keypair $KEYPAIR --bypass-warning" >&2
}
trap on_fail ERR

solana program deploy \
  --url "$RPC_URL" \
  --keypair "$KEYPAIR" \
  --program-id "$PROGRAM_KEYPAIR" \
  --buffer "$BUFFER_KEYPAIR" \
  ${MAX_LEN_OPTS[@]+"${MAX_LEN_OPTS[@]}"} \
  ${SEND_OPTS[@]+"${SEND_OPTS[@]}"} \
  --max-sign-attempts 20 \
  --with-compute-unit-price 10000 \
  "$PROGRAM_SO"

trap - ERR
rm -f "$BUFFER_KEYPAIR"
echo "배포 끝. 남은 잔액 $(solana balance "$DEPLOYER" --url "$RPC_URL")"
solana program show "$PROGRAM_ID" --url "$RPC_URL" --keypair "$KEYPAIR"

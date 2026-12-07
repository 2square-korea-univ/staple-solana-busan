# 이 폴더 작업에 쓰는 도구 경로를 현재 셸에만 건다. 셸 프로필(~/.zshrc 등)은 건드리지 않는다.
#
#   source scripts/env.sh
#
# 표준 위치에 설치했다면(rustup은 ~/.cargo, Solana CLI는 ~/.local/share/solana, anchor는 PATH)
# 아래 분기는 Solana CLI 경로만 더한다. 이 저장소를 만든 맥처럼 rustup과 anchor를
# ~/.local/share/stpl-solana 아래에 따로 깔았다면 그 경로도 더한다.

STPL_TOOLS="$HOME/.local/share/stpl-solana"

if [ -d "$STPL_TOOLS/cargo/bin" ]; then
  export RUSTUP_HOME="$STPL_TOOLS/rustup"
  export CARGO_HOME="$STPL_TOOLS/cargo"
  PATH="$CARGO_HOME/bin:$PATH"
fi
if [ -d "$STPL_TOOLS/bin" ]; then
  PATH="$STPL_TOOLS/bin:$PATH"
fi
if [ -d "$HOME/.local/share/solana/install/active_release/bin" ]; then
  PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
fi
export PATH

# Anchor CLI가 입력을 기다리며 멈추지 않게 한다.
export NO_DNA=1

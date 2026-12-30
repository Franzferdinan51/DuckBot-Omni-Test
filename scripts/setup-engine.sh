#!/usr/bin/env bash
# Build the local llama.cpp-omni engine used by DuckBot Omni.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENGINE_DIR="${DUCK_BOT_OMNI_SRC:-$HOME/llama.cpp-omni}"
BIN="${DUCK_BOT_OMNI_BIN:-$ENGINE_DIR/build/bin/llama-omni-server}"

if [[ -x "$BIN" ]]; then
  echo "✓ llama-omni-server already built: $BIN"
  "$BIN" --version 2>/dev/null | head -3 || true
  exit 0
fi

if [[ ! -d "$ENGINE_DIR/.git" ]]; then
  echo "→ Cloning OpenBMB/llama.cpp-omni into $ENGINE_DIR"
  git clone --depth 1 https://github.com/OpenBMB/llama.cpp-omni.git "$ENGINE_DIR"
fi

CMAKE="${CMAKE_BIN:-$(command -v cmake || true)}"
[[ -x "$CMAKE" ]] || CMAKE="/opt/homebrew/bin/cmake"
[[ -x "$CMAKE" ]] || { echo "cmake is required. Install it with: brew install cmake ninja"; exit 1; }

echo "→ Configuring llama.cpp-omni (Metal)"
cd "$ENGINE_DIR"
"$CMAKE" -B build -DCMAKE_BUILD_TYPE=Release
echo "→ Building llama-omni-server"
"$CMAKE" --build build --target llama-omni-server -j "${BUILD_JOBS:-8}"
ls -lh "$BIN"
echo
echo "✓ Engine ready. Point DuckBot Omni at it with:"
echo "  DUCK_BOT_OMNI_BIN=\"$BIN\" npm run dev"
echo
echo "Model pack expected at ~/model-downloads/MiniCPM-o-5_5-Q4_K_M (override with DUCK_BOT_OMNI_MODEL_DIR)."

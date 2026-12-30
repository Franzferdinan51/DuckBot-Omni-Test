#!/usr/bin/env bash
# Build the local llama.cpp-omni engine used by DuckBot Omni (macOS and Linux).
set -euo pipefail

OS="$(uname -s)"
case "$OS" in
  Darwin|Linux) ;;
  *)
    echo "setup-engine.sh supports macOS and Linux. On Windows, build llama-omni-server with CMake (see docs/PLATFORMS.md)." >&2
    exit 1
    ;;
esac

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
if [[ -z "$CMAKE" && "$OS" == "Darwin" && -x "/opt/homebrew/bin/cmake" ]]; then
  CMAKE="/opt/homebrew/bin/cmake"
fi
if [[ -z "$CMAKE" || ! -x "$CMAKE" ]]; then
  if [[ "$OS" == "Darwin" ]]; then
    echo "cmake is required. Install it with: brew install cmake ninja" >&2
  else
    echo "cmake is required. Install it with your package manager (e.g. sudo apt install cmake ninja-build)." >&2
  fi
  exit 1
fi

echo "→ Configuring llama.cpp-omni ($OS)"
cd "$ENGINE_DIR"
# Optional extra CMake flags, e.g. CMAKE_ARGS="-DGGML_CUDA=ON" or "-DGGML_VULKAN=ON".
EXTRA_CMAKE_ARGS=( ${CMAKE_ARGS:-} )
"$CMAKE" -B build -DCMAKE_BUILD_TYPE=Release ${EXTRA_CMAKE_ARGS[@]+"${EXTRA_CMAKE_ARGS[@]}"}
echo "→ Building llama-omni-server"
"$CMAKE" --build build --target llama-omni-server -j "${BUILD_JOBS:-8}"
ls -lh "$BIN"
echo
echo "✓ Engine ready. Point DuckBot Omni at it with:"
echo "  DUCK_BOT_OMNI_BIN=\"$BIN\" npm run dev"
echo
echo "Model pack expected at ~/model-downloads/MiniCPM-o-5_5-Q4_K_M (override with DUCK_BOT_OMNI_MODEL_DIR)."

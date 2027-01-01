#!/usr/bin/env bash
# Reproducible local release builder for Scientifica CLI + Native C-ABI Shared Library.
# Outputs stripped binaries + SHA-256 checksums into dist/release/ (zero telemetry, offline).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${ROOT}/dist/release"
mkdir -p "${OUT}"

cd "${ROOT}"
echo "Building Scientifica CLI and libscientifica_core (release)..."
cargo build --release --locked -p scientifica-core -p scientifica-cli

cp -f target/release/scientifica "${OUT}/scientifica"
if [ -f target/release/libscientifica_core.dylib ]; then
  cp -f target/release/libscientifica_core.dylib "${OUT}/libscientifica_core.dylib"
elif [ -f target/release/libscientifica_core.so ]; then
  cp -f target/release/libscientifica_core.so "${OUT}/libscientifica_core.so"
fi
cp -f crates/scientifica-core/include/scientifica_core.h "${OUT}/scientifica_core.h"

(
  cd "${OUT}"
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 * > SHA256SUMS.txt
  else
    sha256sum * > SHA256SUMS.txt
  fi
)

echo "Built release artifacts in ${OUT}:"
ls -lh "${OUT}"

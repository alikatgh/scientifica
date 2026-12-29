#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v xcodegen >/dev/null 2>&1; then
  echo "error: xcodegen is required. Install with: brew install xcodegen" >&2
  exit 1
fi

echo "==> Generating Scientifica.xcodeproj"
xcodegen generate --spec project.yml

echo "==> Running ScientificaCore unit tests"
(cd Packages/ScientificaCore && swift test)

echo "==> Building Scientifica (Debug)"
xcodebuild \
  -project Scientifica.xcodeproj \
  -scheme Scientifica \
  -configuration Debug \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  build

echo "==> Build succeeded! Open Scientifica.xcodeproj in Xcode to run or archive."

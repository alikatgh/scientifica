#!/bin/sh
# Xcode Cloud post-clone hook for Scientifica (macOS + iOS/iPadOS).
# Regenerates Scientifica.xcodeproj from project.yml cleanly via XcodeGen.
set -euo pipefail

cd "$CI_PRIMARY_REPOSITORY_PATH"
if ! command -v xcodegen >/dev/null 2>&1; then
  brew install xcodegen
fi
xcodegen generate --spec project.yml

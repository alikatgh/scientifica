#!/usr/bin/env bash
# Copyright (c) 2026 Aulenor LLC. All rights reserved.
# 1-command Scientifica Android Beta Release (Always-Free GCP Cloud Build + Local JDK 21 Signing + Play Closed Testing `alpha`).
# Mirrors the exact Julus & Jours Android Beta Testers playbook.
#
# Usage:
#   ./scripts/release_android_beta.sh                           # Build, test, sign -> ~/Downloads/scientifica-release-signed.aab
#   ./scripts/release_android_beta.sh --upload-play             # Build, test, sign AND publish directly to Google Play Closed Testing (`alpha`)
#   ./scripts/release_android_beta.sh --upload-play --notes "..."

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CLOUD_BUILDER="/Users/s_avelova/Documents/projects/Days/scripts/cloud_build_android.sh"

if [ ! -x "$CLOUD_BUILDER" ]; then
  echo "ERROR: Shared Android Cloud Build Factory script not found at $CLOUD_BUILDER" >&2
  exit 1
fi

UPLOAD_FLAG=()
NOTES="Scientifica Android Beta: Native PDF Pro Studio, Cross-Device Sync (scientifica://sync), PRISMA 2020, SHA-256 Lab Notebook & 500+ offline scientific tools."
OUT_PATH="${HOME}/Downloads/scientifica-7.1.0-v21-signed.aab"

while [ $# -gt 0 ]; do
  case "$1" in
    --upload-play) UPLOAD_FLAG=(--upload-play --package com.aulenor.scientifica --track alpha --play-status completed); shift ;;
    --notes) NOTES="$2"; shift 2 ;;
    --out) OUT_PATH="$2"; shift 2 ;;
    *) echo "Unknown arg: $1" >&2; exit 2 ;;
  esac
done

exec "$CLOUD_BUILDER" \
  --app scientifica \
  --project-root "$REPO_ROOT" \
  --android-dir android \
  --extra-dir Tests \
  --signing-props android/release-keystore.properties \
  --run-tests \
  --out "$OUT_PATH" \
  ${UPLOAD_FLAG[@]+"${UPLOAD_FLAG[@]}"} \
  --notes "$NOTES"

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$ROOT_DIR/build"
OUT_BIN="$OUT_DIR/typenflow-helper"

mkdir -p "$OUT_DIR"

echo "Building typenflow-helper..."
swiftc -O \
  -target arm64-apple-macos14 \
  -framework Cocoa \
  -framework ApplicationServices \
  -framework ScreenCaptureKit \
  -framework Vision \
  -Xlinker -weak_framework -Xlinker FoundationModels \
  "$ROOT_DIR"/native/helper/*.swift \
  -o "$OUT_BIN"

chmod +x "$OUT_BIN"
echo "Built $OUT_BIN"

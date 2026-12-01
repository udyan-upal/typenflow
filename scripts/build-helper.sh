#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$ROOT_DIR/build"
OUT_BIN="$OUT_DIR/typenflow-helper"

mkdir -p "$OUT_DIR"

SDK_PATH="$(xcrun --show-sdk-path)"
SDK_VERSION="$(xcrun --show-sdk-version)"

if [ ! -d "$SDK_PATH/System/Library/Frameworks/FoundationModels.framework" ]; then
  echo "Error: macOS 26+ SDK with FoundationModels.framework is required (found SDK $SDK_VERSION at $SDK_PATH)." >&2
  exit 1
fi

echo "Building typenflow-helper (arm64, macOS 26+, SDK $SDK_VERSION)..."
swiftc -O \
  -target arm64-apple-macos26 \
  -framework Cocoa \
  -framework ApplicationServices \
  -framework ScreenCaptureKit \
  -framework Vision \
  -framework FoundationModels \
  "$ROOT_DIR"/native/helper/*.swift \
  -o "$OUT_BIN"

chmod +x "$OUT_BIN"
echo "Built $OUT_BIN"

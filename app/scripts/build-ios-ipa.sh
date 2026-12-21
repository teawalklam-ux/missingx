#!/bin/bash
# Build an unsigned arm64 device IPA for sideloading / self-signing.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IOS="$ROOT/ios/App"
OUT="$IOS/output"
DERIVED="$IOS/build"

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "需要在 macOS 上安装 Xcode 后再构建 iOS 包。" >&2
  exit 1
fi

mkdir -p "$OUT"
rm -rf "$OUT/Payload" "$OUT/MissingX-unsigned.ipa"

xcodebuild \
  -workspace "$IOS/App.xcworkspace" \
  -scheme App \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath "$DERIVED" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  DEVELOPMENT_TEAM="" \
  ONLY_ACTIVE_ARCH=NO \
  build

APP="$DERIVED/Build/Products/Release-iphoneos/App.app"
if [[ ! -d "$APP" ]]; then
  echo "未找到 Release-iphoneos/App.app" >&2
  exit 1
fi

mkdir -p "$OUT/Payload"
cp -R "$APP" "$OUT/Payload/App.app"

# Confirm this is a device arm64 binary, not a simulator build.
BIN="$OUT/Payload/App.app/App"
file "$BIN"
lipo -info "$BIN" || true
if ! lipo -info "$BIN" | grep -q arm64; then
  echo "IPA 内不是 arm64 真机二进制。" >&2
  exit 1
fi
if file "$BIN" | grep -qi simulator; then
  echo "构建产物是模拟器包，不能作为真机 IPA。" >&2
  exit 1
fi

(
  cd "$OUT"
  zip -qry MissingX-unsigned.ipa Payload
)

echo "未签名 IPA: $OUT/MissingX-unsigned.ipa"
ls -lh "$OUT/MissingX-unsigned.ipa"

#!/usr/bin/env bash
# Deadlight iOS helper (Capacitor shell). Usage:
#   tools/ios.sh sim [SIM_UDID]   build web + iOS sim app, install & launch on a booted simulator
#   tools/ios.sh device [DEVICE]  build web + signed iOS app, install & launch on a paired iPhone
# Signing: team T32Q6RRC25 (Automatic). DEVICE = coredevice id from `xcrun devicectl list devices`.
set -euo pipefail
cd "$(dirname "$0")/.."
BUNDLE=com.ogg.deadlight
DD="${DEADLIGHT_DERIVED:-$HOME/Library/Developer/Xcode/DerivedData/deadlight-ios}"
mode="${1:-sim}"

npm run build --silent
npx cap sync ios >/dev/null

case "$mode" in
  sim)
    SIM="${2:-$(xcrun simctl list devices booted | grep -oE '[0-9A-F-]{36}' | head -1)}"
    [ -n "$SIM" ] || { echo "no booted simulator"; exit 1; }
    xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
      -destination "id=$SIM" -derivedDataPath "$DD" -quiet build
    APP="$DD/Build/Products/Debug-iphonesimulator/App.app"
    xcrun simctl install "$SIM" "$APP"
    xcrun simctl terminate "$SIM" "$BUNDLE" 2>/dev/null || true
    xcrun simctl launch "$SIM" "$BUNDLE"
    ;;
  device)
    DEV="${2:-}"
    [ -n "$DEV" ] || { echo "usage: tools/ios.sh device <coredevice-id>"; exit 1; }
    xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
      -destination "generic/platform=iOS" -derivedDataPath "$DD" -allowProvisioningUpdates \
      DEVELOPMENT_TEAM=T32Q6RRC25 CODE_SIGN_STYLE=Automatic -quiet build
    APP="$DD/Build/Products/Release-iphoneos/App.app"
    xcrun devicectl device install app --device "$DEV" "$APP"
    xcrun devicectl device process launch --device "$DEV" "$BUNDLE"
    ;;
  *) echo "unknown mode: $mode"; exit 1 ;;
esac

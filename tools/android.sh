#!/usr/bin/env bash
# #45 Android: build the debug APK from the current web build, optionally install it.
#   tools/android.sh            → npm build + cap sync + gradle assembleDebug
#   tools/android.sh install    → … + adb install -r on the connected device / emulator (never launches)
# Needs JDK 21 (Capacitor 8) and the Android SDK; override with JAVA_HOME / ANDROID_HOME.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
if [ -z "${JAVA_HOME:-}" ] || ! "$JAVA_HOME/bin/java" -version 2>&1 | grep -q '"21'; then
  J=$(ls -d "$HOME"/.local/jdks/jdk-21*/Contents/Home 2>/dev/null | head -1)
  [ -n "$J" ] && export JAVA_HOME="$J"
fi
npm run build --silent
npx cap sync android >/dev/null
(cd android && ./gradlew assembleDebug --console=plain -q)
APK=android/app/build/outputs/apk/debug/app-debug.apk
ls -la "$APK"
if [ "${1:-}" = "install" ]; then
  "$ANDROID_HOME/platform-tools/adb" install -r "$APK"
fi

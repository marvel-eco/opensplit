#!/bin/bash
# Build and test without Android Studio open: ./build.sh [gradle tasks]. Prints only problems and the result.
cd "$(dirname "$0")" || exit 1
export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
set -o pipefail
./gradlew --console=plain -q "${@:-:app:assembleDebug}" 2>&1 | { grep -v "^$" || true; } | head -80 && echo "OK"

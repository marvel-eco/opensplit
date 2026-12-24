#!/bin/bash
# Builds for the simulator and prints only what went wrong.
cd "$(dirname "$0")" && xcodebuild -project SplitEco.xcodeproj -scheme SplitEco -destination "${DEST:-generic/platform=iOS Simulator}" -derivedDataPath build "${@:-build}" 2>&1 | grep -E "error:|warning: .*swift|BUILD|TEST|✘|failed" | sort -u | head -40

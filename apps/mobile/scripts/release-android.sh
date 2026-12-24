#!/usr/bin/env bash
# Builds and signs SplitEco's Android release: an APK and an AAB for the Play
# Store. Run by the `mobile-android` component, which gets the secrets below
# from Orun; .github/workflows/mobile-android.yml starts it.
#
#   APP_VERSION_NAME           what people see, e.g. 1.0.0
#   APP_VERSION_CODE           whole number, higher than the last one on Play
#   ANDROID_KEYSTORE_B64       the PKCS#12 release key (alias spliteco), base64
#   ANDROID_KEYSTORE_PASSWORD  its password
#   GOOGLE_SERVICES_JSON_B64   Firebase config, base64; without it push is off
#
# It never leaves an unsigned release behind: anything missing is an error.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

fail() { echo "::error title=Android release::$1"; exit 1; }

name="${APP_VERSION_NAME:-}"
code="${APP_VERSION_CODE:-}"
[[ "$name" =~ ^[0-9]+(\.[0-9]+){1,2}$ ]] || fail "APP_VERSION_NAME must look like 1.0.0."
[[ "$code" =~ ^[1-9][0-9]{0,8}$ ]] || fail "APP_VERSION_CODE must be a whole number above 0."
[ -n "${ANDROID_KEYSTORE_B64:-}" ] || fail "ANDROID_KEYSTORE_B64 is not set in Orun (see apps/mobile/docs/runbook.md)."
[ -n "${ANDROID_KEYSTORE_PASSWORD:-}" ] || fail "ANDROID_KEYSTORE_PASSWORD is not set in Orun (see apps/mobile/docs/runbook.md)."
[ -d "${ANDROID_HOME:-}" ] || fail "ANDROID_HOME does not point at an Android SDK."

umask 077
work="$(mktemp -d)"
services=android/app/google-services.json
wrote_services=""
cleanup() {
  rm -rf "$work"
  if [ -n "$wrote_services" ]; then rm -f "$services"; fi
}
trap cleanup EXIT

printf '%s' "$ANDROID_KEYSTORE_B64" | base64 -d > "$work/release.p12" 2>/dev/null \
  || fail "ANDROID_KEYSTORE_B64 is not valid base64."
if [ -n "${GOOGLE_SERVICES_JSON_B64:-}" ]; then
  wrote_services=1
  printf '%s' "$GOOGLE_SERVICES_JSON_B64" | base64 -d > "$services" 2>/dev/null \
    || fail "GOOGLE_SERVICES_JSON_B64 is not valid base64."
  node -e 'const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).client ?? [];
    process.exit(c.some((x) => x.client_info?.android_client_info?.package_name === "eco.marvel.spliteco") ? 0 : 1)' "$services" 2>/dev/null \
    || fail "GOOGLE_SERVICES_JSON_B64 is not a Firebase config for eco.marvel.spliteco."
else
  echo "::warning title=Android release::GOOGLE_SERVICES_JSON_B64 is not set: this release has no push notifications."
fi

# Only Gradle needs the password from here on, and nothing needs the rest.
password="$ANDROID_KEYSTORE_PASSWORD"
unset ANDROID_KEYSTORE_B64 ANDROID_KEYSTORE_PASSWORD GOOGLE_SERVICES_JSON_B64

# Never upload what an earlier build left.
rm -rf android/app/build/outputs

pnpm exec cap sync android
(
  cd android
  ANDROID_KEYSTORE_PATH="$work/release.p12" ANDROID_KEYSTORE_PASSWORD="$password" \
  APP_VERSION_NAME="$name" APP_VERSION_CODE="$code" \
    ./gradlew --no-daemon --console=plain :app:assembleRelease :app:bundleRelease
)

apk=android/app/build/outputs/apk/release/app-release.apk
aab=android/app/build/outputs/bundle/release/app-release.aab
[ -s "$apk" ] && [ -s "$aab" ] || fail "The build left no signed APK or AAB."

apksigner="$(find "$ANDROID_HOME/build-tools" -name apksigner -type f | sort -V | tail -1)"
[ -n "$apksigner" ] || fail "No apksigner in the Android SDK."
"$apksigner" verify "$apk" || fail "The APK's signature does not verify."
jarsigner -verify "$aab" | grep -q '^jar verified' || fail "The AAB is not signed."

# The certificate is public (assetlinks.json publishes it); the key is not.
fingerprint="$("$apksigner" verify --print-certs "$apk" | sed -n 's/^.*certificate SHA-256 digest: //p' | head -1)"
echo "::notice title=Android release::SplitEco ${name} (${code}), signed. Certificate SHA-256: ${fingerprint}"

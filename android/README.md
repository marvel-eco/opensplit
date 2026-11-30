# SplitEco for Android (Trusted Web Activity)

The Android app is SplitEco's web app in a full-screen Trusted Web Activity,
built with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) by
`.github/workflows/android.yml` and published as a GitHub Release
(`spliteco.apk`, plus an `.aab` for the Play Store).

- Package: `app.spliteco.twa`, origin `https://spliteco.app`.
- Signing: a PKCS#12 key in the repo secrets `ANDROID_KEYSTORE_B64` and
  `ANDROID_KEYSTORE_PASSWORD` (alias `spliteco`), backed up in Orunbase
  secrets. **Never lose it**: Android only installs updates signed with the
  same key.
- `apps/web-console-next/public/.well-known/assetlinks.json` carries the key's
  SHA-256 fingerprint; without it the app shows a browser bar.
- To release: bump `appVersionCode` / `appVersionName` in `twa-manifest.json`
  and run the **Android app** workflow (Actions → Android app → Run).

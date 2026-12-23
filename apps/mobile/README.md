# SplitEco for iOS and Android

One Capacitor project that ships the live site (`https://spliteco.app`) as a
phone app, with native sign-in, push, share-in, the balance widget and the
native navigation bar. The epic is in
[specs/epics/mobile-apps](../../specs/epics/mobile-apps/README.md).

The app loads the site, so most changes reach phones with a web deploy. A new
app build is needed only when something under `apps/mobile` changes.

## Android

Package `eco.marvel.spliteco`. (The folder `android/` at the top of the repo
is a different, older app: a Trusted Web Activity wrapper, `app.spliteco.twa`.)

### Build on your machine

You need Node 22, pnpm, JDK 21 and the Android SDK (platform 36, build-tools
36), with `ANDROID_HOME` pointing at it.

```bash
pnpm install
```

```bash
cd apps/mobile && pnpm exec cap sync android
```

```bash
cd apps/mobile/android && ./gradlew assembleDebug
```

The APK lands in `android/app/build/outputs/apk/debug/`.

Always run `cap sync` first. It rewrites two generated files that point into
`node_modules` (`android/capacitor.settings.gradle` and
`ios/App/CapApp-SPM/Package.swift`); when a dependency changes, the copies in
the repo go stale and the build fails without it.

### Build in CI

`.github/workflows/mobile-android.yml`:

- every pull request that touches `apps/mobile` gets a debug build, with the
  APK as an artifact;
- **Run workflow** makes a release APK and an AAB for the Play Store from a
  version name and a version code.

### Release settings

A release is numbered and signed from outside the repo, by Gradle property or
environment variable:

| Setting | Gradle property | Environment variable | Default |
|---|---|---|---|
| Version code | `appVersionCode` | `APP_VERSION_CODE` | `1` |
| Version name | `appVersionName` | `APP_VERSION_NAME` | `1.0` |
| Keystore file | `androidKeystorePath` | `ANDROID_KEYSTORE_PATH` | none: unsigned |
| Keystore password | `androidKeystorePassword` | `ANDROID_KEYSTORE_PASSWORD` | |
| Key alias | `androidKeyAlias` | `ANDROID_KEY_ALIAS` | `spliteco` |
| Key password | `androidKeyPassword` | `ANDROID_KEY_PASSWORD` | the keystore password |

In CI these come from repository secrets, by name only:
`ANDROID_KEYSTORE_B64` (the keystore, base64) and `ANDROID_KEYSTORE_PASSWORD`.
They are the secrets the TWA workflow already uses. Never commit a keystore or
a password.

The Play Store wants each upload's version code higher than the last.

### Firebase (push)

Push needs `google-services.json` in `android/app/`. It is not in the repo.
Without it the app builds and runs with push switched off. In CI, store the
file base64-encoded in the secret `GOOGLE_SERVICES_JSON_B64`.

### Not done yet

- The release is not shrunk (`minifyEnabled false`): Capacitor finds its
  plugins by name at run time, and no shrunk build has been tried on a phone.
- Links to `spliteco.app` do not open the app yet: `assetlinks.json` on the
  site lists only the TWA's package.

## iOS

Open `ios/App/App.xcodeproj` in Xcode on a Mac, after `pnpm exec cap sync ios`.
There is no CI build for iOS. Sign in with Apple and the push key wait on an
Apple Developer account (see the epic's status file).

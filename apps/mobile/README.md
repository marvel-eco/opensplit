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
- **Run workflow** on `main` makes a signed release APK and an AAB for the Play
  Store from a version name and a version code. Orun runs that build, as the
  component `mobile-android` ([component.yaml](component.yaml)), and gives it
  the signing key: see the [runbook](docs/runbook.md).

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

A CI release takes the key from the Orun secrets `ANDROID_KEYSTORE_B64` (the
keystore, base64) and `ANDROID_KEYSTORE_PASSWORD`, and stops if either is
missing. Never commit a keystore or a password.

The Play Store wants each upload's version code higher than the last.

### Firebase (push)

Push needs `google-services.json` in `android/app/`. It is not in the repo.
Without it the app builds and runs with push switched off. A CI
release takes the file, base64-encoded, from the Orun secret
`GOOGLE_SERVICES_JSON_B64`.

### Not done yet

- The release is not shrunk (`minifyEnabled false`): Capacitor finds its
  plugins by name at run time, and no shrunk build has been tried on a phone.
- Links to `spliteco.app` do not open the app yet: `assetlinks.json` on the
  site lists only the TWA's package.

## The icon

The mark is a milled gold coin cut in two, on black (epic own-look, OL-2).
`assets/mark.svg` is the vector master; the five PNGs beside it are rendered
from it and are what `pnpm assets` (`capacitor-assets generate`) turns into
the Android mipmaps and splash screens, the iOS app icon and launch images,
and the `icons/*.webp` set.

Three things `pnpm assets` does not get right, so redo them after running it:

- It rewrites `android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml`
  and `ic_launcher_round.xml` without the `<monochrome>` line that gives
  Android 13+ its themed icon. Put the line back (see git history). The
  `ic_launcher_monochrome.png` files it points at are not generated either:
  they are the mark alone in white on a transparent 108dp canvas.
- It reformats `AndroidManifest.xml`. Discard that change.
- It draws the two layers of the Android icon at 48dp, but they fill 72dp of the
  108dp canvas (the 16.7% inset), so the launcher stretches them and the icon
  looks soft (MB-28). Render them at 72dp:

  ```bash
  R=android/app/src/main/res
  for p in ldpi:54 mdpi:72 hdpi:108 xhdpi:144 xxhdpi:216 xxxhdpi:288; do
    for l in foreground background; do
      sips -z ${p##*:} ${p##*:} assets/icon-$l.png --out $R/mipmap-${p%%:*}/ic_launcher_$l.png
    done
  done
  ```

The site's own icons live in `apps/web-console-next/public/icons/`, and the
mark drawn inside the app is `components/splits/brand-mark.tsx`: keep all of
them the same drawing.

## iOS

Open `ios/App/App.xcodeproj` in Xcode on a Mac, after `pnpm exec cap sync ios`.
There is no CI build for iOS. Sign in with Apple and the push key wait on an
Apple Developer account (see the epic's status file).

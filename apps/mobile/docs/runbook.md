# mobile-android — runbook

## Store the secrets (once)

Three values, in the `prod` environment of the workspace:

| Secret | What it is | Needed |
|---|---|---|
| `ANDROID_KEYSTORE_B64` | the release key, a PKCS#12 keystore with the alias `spliteco`, base64 | yes |
| `ANDROID_KEYSTORE_PASSWORD` | its password | yes |
| `GOOGLE_SERVICES_JSON_B64` | Firebase's `google-services.json` for `eco.marvel.spliteco`, base64 | for push |

Store each with `orun secrets set <KEY> --org <workspace> --env prod`. Keep the
keystore and its password somewhere of your own as well: every update has to be
signed with the same key.

## Release

1. GitHub Actions → **Android app (Capacitor)** → **Run workflow**, on `main`.
2. Give the version people see (`1.0.0`) and a version code higher than the
   last one uploaded to Google Play.
3. Download the artifact `spliteco-android-<version>` and upload the `.aab` in
   Play Console.

The run prints the signing certificate's SHA-256, which is public:
`assetlinks.json` and Firebase ask for it.

## Rollback

Google Play does not take a lower version code. Release the older commit's
code again with a higher one.

## Common failures

- **A secret cannot be resolved**: `ANDROID_KEYSTORE_B64` or
  `ANDROID_KEYSTORE_PASSWORD` is not stored in `prod`.
- **The environment is refused**: the repository link's CI settings in the
  Orun workspace have to allow `android-release` on `main`.
- **"keystore password was incorrect"**: the password does not belong to that
  keystore.
- **"No key with alias 'spliteco'"**: the keystore holds a different alias.

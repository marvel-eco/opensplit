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

## Register the signing key with Google (once)

Continue with Google opens Google's account card only for a build Google knows.
In the Google Cloud project that holds the web client (project number
437655333636; not the Firebase project), create an OAuth client of type
**Android**:

- package name `eco.marvel.spliteco`
- SHA-1 `57:57:53:D6:4E:BD:E6:0C:3A:E2:83:54:C8:AB:DC:AC:E7:43:CF:5A`, the
  release key's certificate (public)

Google Play signs what it delivers with a key of its own. Once the app is there,
add a second Android client with the SHA-1 from Play Console's app signing
page. Nothing in the code changes: the app keeps using the web client's id.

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
- **"Google couldn't sign you in here" after picking an account**: Google doesn't know the key
  this build is signed with; see "Register the signing key with Google".

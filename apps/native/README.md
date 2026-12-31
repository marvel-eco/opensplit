# SplitEco, native

Two apps, one design: SwiftUI for iPhone (`ios/`, iOS 18 and later) and Kotlin
with Jetpack Compose for Android (`android/`, Android 8 and later). They talk to
the same API as the web app.

The app in the stores is still the Capacitor one in `apps/mobile`. These use the
same app ID, so keep `apps/mobile` until they have replaced it in both stores.
Nothing here deploys: there is no `component.yaml`.

## Run it

Start the API on this machine. It needs `pnpm install` first, uses its own local
database, and never touches stage or prod:

```bash
node apps/native/dev/local-api.mjs
```

```bash
node apps/native/dev/seed.mjs
```

The test people are `asha@example.test`, `ben@example.test` and
`mira@example.test`. Debug builds fill in the sign-in code themselves.
`local-api.mjs --reset` wipes the local database.

**iPhone.** Open `ios/SplitEco.xcodeproj`, or build with
`DEST='id=<simulator>' ./build.sh`. `API_BASE` in the environment overrides the
API address.

**Android.** Open `android/` in Android Studio, or run `./build.sh`. The emulator
reaches the local API at `10.0.2.2:8787`; `-PapiBase=` overrides it. Judge
animation with `./build.sh :app:assembleSmooth`, which is optimised like a
release; debug builds of Compose drop frames. It doesn't fill in sign-in codes,
so sign in on a debug build first and install over it.

## Push notifications

Push goes through Firebase, like the Capacitor app. The config files are kept out
of git; without them the apps build and run with push off, and nobody is asked.
Copy them from the Firebase console, or from `apps/mobile`:

- iPhone: `ios/SplitEco/GoogleService-Info.plist`
- Android: `android/app/google-services.json`, or `-PgoogleServices=<path>`

The local API stores a phone's address but can't send. To see a notification in
the iPhone simulator, put `aps.alert` and a `url` such as
`/orgs?group=<id>&expense=<id>` in a JSON file, then:

```bash
xcrun simctl push booted eco.marvel.spliteco.dev notification.json
```

Before iPhones get any for real, Firebase needs the app's APNs key, and the App
ID needs the Push Notifications capability. The widget and the share
sheet need the App Group `group.eco.marvel.spliteco`, which the Capacitor app also
uses, on the app, `eco.marvel.spliteco.BalanceWidget` and
`eco.marvel.spliteco.ShareExtension`.

## Phone sign-in (iPhone)

Firebase texts the code and the server checks Firebase's proof, as on the web. The
button shows only when all of these hold, so a build without them just hides it:

- the server has texts on (`FIREBASE_PROJECT_ID`),
- the build has a `GoogleService-Info.plist` for the same Firebase project,
- `ios/Firebase.local.xcconfig`, which git ignores, has one line:
  `FIREBASE_SCHEME = app-` and then the plist's `GOOGLE_APP_ID` with dashes for its colons.

Firebase first checks that the request comes from the app. With the APNs key in Firebase
and push turned on for the App ID it does that silently; without them it opens a short web
check and comes back through that address. A test number set in the Firebase console
(Authentication → Sign-in method → Phone) gets no text and always has the same code.

## Test it

```bash
apps/native/ios/build.sh test
```

```bash
apps/native/android/build.sh :app:testDebugUnitTest
```

A pull request that touches this folder does both on GitHub
(`.github/workflows/native-apps.yml`).

`shared/money-examples.json` holds splits, balances and spending worked out by
the web app's own code. Both apps must reach the same answers, and
`tests/web-console-next/src/native-money-examples.test.ts` fails when the web
app's rules move away from the file. After a deliberate change, run that test
with `UPDATE_EXAMPLES=1`, then fix both apps.

## Where things are

| | iPhone | Android |
|---|---|---|
| Data, API, money rules | `SplitEco/Core`, and `Shared` for what the widget and share sheet use too | `core` |
| Colours, springs, haptics, shared pieces | `SplitEco/Design`, `Shared` | `design` |
| Screens | `SplitEco/Screens` | `screens` |
| Balance widget | `BalanceWidget` | `BalanceWidgetProvider.kt` |
| Friends from contacts | `Core/Contacts.swift`, `Screens/ContactsSheet.swift` | `core/Contacts.kt`, `screens/Contacts.kt` |
| Sharing a receipt in | `ShareExtension`, `Shared/SharedPhoto.swift` | `Store.receive`, from `MainActivity` |

- Use the system's own component first. Only the coin, keypad, spending graph
  and scanner outline are drawn by hand.
- The iPhone bar is the system `TabView`. Don't give it a background or an
  appearance; iOS 26 and later draw the glass.
- Springs live in `Motion` and touches in `Haptics`, one name per moment. Don't
  write either inline.
- Keep the widget's names (`BalanceWidget`, `BalanceWidgetProvider`). The released app
  uses them, so a widget already on a home screen survives the update.
- Amber belongs to the logo. Green and red are for money; red also deletes.

## Not built yet

Sign in with Apple. AI connectors open on the web.

Both apps know what to do with a link to spliteco.app (`Opened` in `core/Push.kt` and
`Core/Push.swift`: an invite, a group or a split), but phones keep opening those in the
browser until the website names the apps. That needs two things only the owner has:

- **Android:** the SHA-256 fingerprint of the key that signs the released app. Add
  `eco.marvel.spliteco` with it to `apps/web-console-next/public/.well-known/assetlinks.json`,
  beside the entry that is there.
- **iPhone:** the Apple Team ID of a paid account. Add
  `public/.well-known/apple-app-site-association`, served as `application/json`, with
  `<Team ID>.eco.marvel.spliteco` for `/join` and `/orgs`, and the
  `com.apple.developer.associated-domains` entitlement with `applinks:spliteco.app`. A free
  account can't sign that entitlement, so it isn't in the project yet.

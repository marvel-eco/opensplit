# Design: SplitEco on iOS and Android

## Model

```
apps/mobile/                Capacitor project (config, plugins, native folders)
  ios/                      Xcode project + ShareExtension + Widget targets
  android/                  Gradle project + Glance widget
apps/web-console-next/
  src/lib/native.ts         the only place the web app asks "am I in the shell?"
```

The shell loads the deployed site (`server.url`); it bundles no copy of the web
app. A deploy of `web-console-next` updates both phone apps with no store
release. Store releases are needed only when native code changes.

## Decisions

**§1 Capacitor over the live site, not a native rewrite.** The UI is 27 split
components already tuned against real Splitwise screenshots
([opensplit-ui-taste]). A rewrite would build that look twice more and keep three
UIs in step forever.
*Rejected: SwiftUI + Kotlin apps.* They feel more native, but cost ~3× the work
and every screen change ships three times. If the hybrid feel still falls short
after MB7, Home and the group list are the screens to rebuild natively first.
*Rejected: a bare website wrapper.* App Store rule 4.2 rejects those; the native
features in MB2–MB6 are also what makes the app acceptable.

*Reversed by the owner in December 2026 (MB-31):* SplitEco is being rebuilt as
two native apps in `apps/native`, SwiftUI for iPhone and Kotlin with Jetpack
Compose for Android, for native motion, haptics and transitions. The cost above
stands: a change to a screen now ships three times. The money rules are held
together by examples generated from the web app's code, which both apps test
against. `apps/mobile` stays the released app until the native ones replace it
in both stores; the rest of this document describes that app.

**§2 `lib/native.ts` is the only bridge.** Every native call (haptics, contacts,
installed apps, push token, shared file) goes through one module that does
nothing in a browser. The website keeps behaving exactly as today, and a
reviewer can see the whole native surface in one file.

**§3 Sign-in leaves the web view.** Google refuses OAuth inside embedded web
views on both platforms. The app opens sign-in in `ASWebAuthenticationSession`
(iOS) or Chrome Custom Tabs (Android). `identity-worker` finishes OAuth as
today, then redirects to `spliteco://auth?code=…` with a single-use code that
expires in 60 s. The app swaps the code for a session token over HTTPS. The
token stays in `localStorage` (where the web app reads it) and is mirrored to
Keychain / EncryptedSharedPreferences, then restored on launch if the web view's
storage was cleared. (This covers losing the web view's storage, such as iOS
evicting it. Android's Settings → "Clear data" erases the app's encrypted
copy too, so that one does sign you out.)

As built (MB-3): the app sends a PKCE S256 challenge with `?native=1` on the
ordinary start URL, so a stolen `spliteco://` code is useless without the
verifier that never leaves the phone. The code row stores only a hash of the
code and the token sealed with a key derived from the code. Exchange deletes
the row before checking, so a wrong verifier burns the code. The shell's own
plugin (`apps/mobile/plugins/native-auth`) is read from `Capacitor.Plugins`,
because remote-URL mode has no `registerPlugin`.

On Android, Google sign-in stays in the app (MB-26): `googleCard` asks
Credential Manager for Google's account card and posts the ID token to
`/v1/auth/oauth/google/id-token`, as the website does. Google shows the card
only to a build whose package name and signing key are registered as an Android
OAuth client in the same Google project as the web client. Otherwise, and in
older app builds, sign-in uses the Custom Tab above.

**§4 Sign in with Apple everywhere.** Rule 4.8 requires it on iOS when Google is
offered. It is added as an `identity-worker` OAuth provider beside `google.ts`,
so the web and Android get it too: one account works on every surface.

**§5 One push path: FCM.** FCM delivers to Android directly and to iOS through
APNs. That means one sender in `projects-worker` beside `web-push.ts`, one token
table (`split_native_push_tokens`, with a platform column) and one fan-out in
`splits/notifications.ts`. Web Push stays for browsers.
*Rejected: a direct APNs sender plus FCM for Android*, which means two senders,
two kinds of credential and two retry paths for the same message.

**§6 Share-in reuses the scanner path.** Android already uses
`/orgs?share=1` through the web share target. The iOS Share Extension and the
Android intent hand the image to the app, which serves it to the page the same
way the service worker's `spliteco-share` cache does. The scanner does not change.

**§7 The widget reads, never writes.** The widget calls `GET /splits/balances`
with the token from the shared keychain or app group and shows one number in the
Splitwise style. It refreshes on a 30-minute timeline and on a silent push sent
after any save that changes your balance. Adding expenses stays in the app.

**§8 Links open the app.** Universal Links / App Links on the prod host, so a
group invite (`/join/…`) or a notification opens the app when it is installed
and the site when it is not.

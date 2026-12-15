# Implementation status

| # | Milestone | State | PR |
|---|---|---|---|
| MB0 | Spec | Done | #42 |
| MB1 | Shell | Done | #46 |
| MB2 | Sign-in | Google done (MB-3); Sign in with Apple waits on the Apple Developer account (MB-9) | #52 |
| MB3 | Device features | Done | #98 |
| MB4 | Push | Built; off until the Firebase project and FCM_SERVICE_ACCOUNT exist | #101 |
| MB5 | Share a bill in | Done | #99 |
| MB6 | Balance widget | Done (silent-push refresh comes with MB4) | #100 |
| MB7 | Release | Not started | |
| MB8 | Native chrome | Done (needs a new iOS build to show) | #104 |
| MB9 | Find friends by phone | Phone numbers done (MB-11); contact matching (MB-12) and the new people picker (MB-13) next | #105 |

## Departures from design.md
- MB1: inside the phone apps the site no longer offers to install itself. `isStandalone()` in `lib/install-app.ts` counts the app as installed, which hides the Home "Install SplitEco" banner and the Account "Install app" row.
- MB1: Universal Links / App Links files moved out of MB-2; they need the Apple Team ID and the signing fingerprint.
- MB2: Sign in with Apple split into its own task, MB-9. It cannot be built or tested without the owner's Apple Developer account, while Google sign-in can ship now.
- MB2: Android "Clear data" erases the encrypted session copy, so the mirror covers lost web view storage only (design §3).
- MB3: the contacts picker fills the person's **name** only. SplitEco has no phone field for a person (none in `packages/contracts`), and adding one is a schema change outside MB-4. The picked number is returned by `pickContact()` for when a phone field exists.
- MB3: device features live in a second shell plugin, `apps/mobile/plugins/native-device` (`NativeDevice`), beside `native-auth`, so sign-in and device code stay apart. Neither platform asks for the Contacts permission: both use the system picker, which hands back only the contact chosen.
- MB3: an app built before MB-4 loads the same live site without the plugin; `lib/native.ts` then keeps today's behaviour (`navigator.vibrate`, the old UPI buttons, no contacts button). Chrome on Android also gets the contacts button through the browser's Contact Picker API.
- MB3: on iOS the UPI sheet can only ask about schemes declared in `LSApplicationQueriesSchemes`: Google Pay, PhonePe and Paytm. Android lists every installed app that answers `upi://pay`, plus its own chooser as "Other UPI app".
- MB5: the page takes a shared image through `onSharedImage()` in `lib/native.ts`, which feeds the same `sharedFile` state the browser share target fills from the `spliteco-share` cache. One small effect in `opensplit-app.tsx` subscribes to it (the contract named only `native.ts`); the scanner is unchanged.
- MB5: iOS uses a Share Extension target (`ios/App/ShareExtension`) and the App Group `group.eco.marvel.spliteco`, added to both targets' entitlements. A device build needs that App Group registered on the Apple Developer account (MB-9 / MB-8); the simulator runs without it. If iOS will not open the app from the extension, the image waits and the scanner opens the next time SplitEco comes to the front.
- MB5: `tests/web-console-next/src/native-bridge.test.ts` now covers the MB-4 and MB-5 bridge (fallbacks, UPI lists, contacts, share-in).
- MB5 fix: through `window.Capacitor.Plugins`, iOS's `addListener` returns the handle itself, not a Promise. `onSharedImage` called `.then` on it, which threw on every signed-in iOS launch ("Something went wrong"). `listen()` in `lib/native.ts` now takes either kind and never throws; Android was never affected.
- MB6: the page hands the widget its lines through `updateWidget()` in `lib/native.ts` whenever the balances query changes (after your own saves, and after the live events RT-2..RT-5 deliver someone else's), and `{ signedOut }` on sign-out from `session.tsx`. The widget itself refetches `GET …/splits/balances` every 30 minutes. The silent push in §7 needs FCM (MB4, not set up yet), so a change made by someone else while SplitEco is closed shows within 30 minutes, not one.
- MB6: no projects-worker change was needed; the widget reads the existing org balances route.
- MB6: iOS adds a WidgetKit target (`ios/App/BalanceWidget`, small and medium) in the same App Group, and NativeAuth now writes the session to the App Group's keychain so the widget can read it. A phone signed in before MB-7 keeps its old keychain item until the next sign-in; until then the widget shows the last lines the app gave it instead of refetching. Android reads the session NativeAuth already keeps in EncryptedSharedPreferences.
- MB4: the migration is 370 (`370_opensplit_native_push`), because 340 was taken by `340_opensplit_bills_r2` by the time MB-5 started.
- MB4: phones get an FCM token from `@capacitor-firebase/messaging` 8.7. iOS needs the Firebase SDK because Workers can't open the HTTP/2 connection APNs requires, so FCM relays to APNs for us. The server signs in to FCM HTTP v1 with the `FCM_SERVICE_ACCOUNT` secret, the Firebase service-account JSON. Without it nothing is sent, and the app's switch says phone notifications aren't switched on yet.
- MB4: switching it on means: create the Firebase project; put `google-services.json` in `apps/mobile/android/app/` and `GoogleService-Info.plist` in `apps/mobile/ios/App/App/` (both currently absent, so neither build starts Firebase); upload the APNs key (Apple Developer account); set `FCM_SERVICE_ACCOUNT` and add it to `runtimeSecrets` and `secrets` in `apps/projects-worker/component.yaml`.
- MB4: the app reuses the "Notifications on this device" switch (`lib/push.ts` has a phone-app branch). Signing in registers the token and asks for permission once; Log out removes it. A tap opens `/orgs?group=…&expense=…`, and the deep link now opens the expense. Browser pushes use the same link.
- MB4: account deletion removes the phone tokens outside its atomic batch, so a worker deployed before migration 370 runs still deletes the rest.
- MB4: §7's silent push to refresh the widget is not sent yet; the widget's own 30-minute refresh stays.
- MB8: the iPhone app's tab bar is a native `UITabBar` (`NativeTabBarController` in the NativeDevice plugin), so iOS draws it with its own Liquid Glass and follows Clear/Tinted, Reduce Transparency, Increase Contrast and Dynamic Type. The page keeps its own bar laid out but invisible (`opacity: 0`) and checks with `isCovered()` whether a sheet is drawn over it; while one is, the native bar hides. Add is not a tab: it is a separate round glass button (`UIButton.Configuration.prominentGlass`, teal) floating just above the bar's trailing end, so the bar keeps its full width for the four places and Add can never hold the selection. The page's list ends higher in this mode so the button doesn't cover its last row.
- MB8: the round header buttons and pill buttons (`ROUND_BTN`, `PILL_BTN`) stay web but get a CSS glass look inside the iOS app only (`html[data-shell="ios"]`), solid again under Increase Contrast or Reduce Transparency. iOS builds without the native bar get the same CSS glass on the web bar.
- MB8: it needs a new iOS build. Until one is installed, the live site sees no `showTabBar` and keeps the web bar.
- MB9 (MB-11): numbers are verified with a 6-digit code sent on WhatsApp through `WhatsAppGateway` (`splits/whatsapp.ts`). The one adapter today is Evolution API (self-hosted; sends from an ordinary WhatsApp number at no per-message cost). Evolution drives WhatsApp the way WhatsApp Web does, which WhatsApp's terms don't allow, so its number may be banned: use a dedicated one. Codes: 10-minute expiry, 5 wrong tries, 30 s between sends, 5 sends an hour per person and 5 an hour per number across accounts.
- MB9 (MB-11): to switch it on, run Evolution API, connect the sending WhatsApp number to an instance, and set `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` and `EVOLUTION_INSTANCE` as projects-worker runtime secrets (add them to `apps/projects-worker/component.yaml`'s `secrets` and `runtimeSecrets` when they exist). Until then the Phone number page says numbers can't be verified yet.
- MB9 (MB-11): only the owner ever sees their number. The table keeps a SHA-256 of the E.164 number for MB-12's contact matching, which compares hashes only and skips people who turned "Let friends find me" off.

# Implementation status

| # | Milestone | State | PR |
|---|---|---|---|
| MB0 | Spec | Done | #42 |
| MB1 | Shell | Done | #46 |
| MB2 | Sign-in | Google done (MB-3); Sign in with Apple waits on the Apple Developer account (MB-9) | #52 |
| MB3 | Device features | Done | #98 |
| MB4 | Push | Not started | |
| MB5 | Share a bill in | Done | #99 |
| MB6 | Balance widget | Done (silent-push refresh comes with MB4) | #100 |
| MB7 | Release | Not started | |

## Departures from design.md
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

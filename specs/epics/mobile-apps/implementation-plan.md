# Implementation plan

Sequencing: MB1 must land first, since everything runs inside the shell. MB2 comes next
because push tokens and the widget need a signed-in native session. MB3, MB4 and
MB5 are independent of each other. MB6 needs MB4's silent push. MB7 goes last.

## MB1 — Shell (MB-2)
**Done when**
- `apps/mobile` builds with `npx cap sync`; the iOS simulator and an Android emulator open the prod site full screen with SplitEco's icon and splash
- `upi:`, `gpay:`, `phonepe:`, `paytmmp:` and `tel:` links open outside the app
- `lib/native.ts` reports `isNative()`/`platform()`; the website behaves identically with it present
- Universal Links and App Links files are served from the prod host

## MB2 — Sign-in (MB-3)
**Done when**
- Google and GitHub sign-in complete in both apps via the system browser sheet and land signed in
- the `spliteco://auth` code is single-use and expires in 60 s (tests in `tests/identity-worker`)
- Sign in with Apple works on iOS and on the web
- clearing the web view's data and relaunching keeps you signed in

## MB3 — Device features (MB-4)
**Done when**
- settle-up plays a native haptic on both phones; browsers keep `navigator.vibrate`
- the UPI sheet shows only payment apps installed on the phone; Android keeps its own app chooser as a fallback
- "Add friend" opens the contacts picker and fills name and phone

## MB4 — Push (MB-5)
**Done when**
- migration 340 adds `split_native_push_tokens`; the app registers its FCM token after sign-in and removes it on sign-out
- the expense and settle-up notifications that reach browsers today reach both phone apps
- tapping a notification opens that group or expense
- a token FCM reports as unregistered is deleted

## MB5 — Share a bill in (MB-6)
**Done when**
- sharing an image to SplitEco from Photos or WhatsApp opens the scanner with that image, on both phones
- the scanner component is unchanged

## MB6 — Balance widget (MB-7)
**Done when**
- small and medium widgets on iOS and a widget on Android show "Overall, you owe ₹X" / "you are owed ₹X" in teal/coral
- the widget updates within a minute of a save that changes your balance (silent push), and every 30 minutes otherwise
- signed out, the widget says "Sign in to SplitEco" and opens the app

## MB7 — Release (MB-8)
**Done when**
- the iOS build is on TestFlight and the Android bundle is on the Play internal testing track
- privacy labels and the Data safety form are filed
- review notes list the native features

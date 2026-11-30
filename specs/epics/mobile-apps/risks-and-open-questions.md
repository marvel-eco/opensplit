# Risks and open questions

## Risks
- **App Store rejection under 4.2 (thin wrapper).** *Mitigation:* MB2–MB6 ship before the first review, and the review notes list them.
- **Google blocks sign-in in web views.** *Mitigation:* §3; sign-in never runs in the web view.
- **The web view's storage gets cleared** (iOS storage limits, Android "clear data"). *Mitigation:* the token is mirrored to secure storage (§3), and app-bound domains on iOS.
- **The prod site is down, so the app is down.** It's the same site and the same uptime. The existing service worker keeps the last copy for offline launches.
- **Store releases can't be rolled back instantly.** *Mitigation:* keep native code small (§2); most changes ship as web deploys.
- **Daily limit on Orunbase deploy tokens (200).** The mobile apps are built locally, not by `orun run`; only the MB2, MB4 and MB6 server changes deploy.

## Open questions (default in bold)
1. App ID and store name: **`eco.marvel.spliteco`, "SplitEco"** on both stores.
2. Sign in with Apple on the web and Android too: **yes**, so one account works everywhere.
3. Push through FCM on both platforms: **yes** (§5).
4. Developer accounts: Apple ($99/yr) and Play Console ($25 once). **Owner to say whose.** MB1–MB6 don't need them; MB7 does.
5. Minimum versions: **iOS 16.4, Android 8 (API 26).**

# SplitEco on iOS and Android

**One Capacitor project ships SplitEco to the App Store and Google Play. The
web app stays the only UI, so every screen already tuned to the Splitwise look
carries over unchanged. Native code goes only where the web can't reach on a
phone: sign-in (Google blocks it inside web views), haptics, contacts, push,
sharing a bill photo in, and a home-screen balance widget.**

## Status

| | |
|---|---|
| State | Backlog: spec under review |
| Key | `MB` |
| Platforms | iOS 16.4+, Android 8 (API 26)+ |
| Estimate | About 4 weeks, one task and one PR per milestone |

## Read in this order
1. [design.md](design.md): the model and decisions, including the rejected alternatives
2. [implementation-plan.md](implementation-plan.md): done-when per milestone
3. [risks-and-open-questions.md](risks-and-open-questions.md)
4. [IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md)

## Milestones

| # | Milestone | What is true when it lands | iOS | Android |
|---|---|---|---|---|
| MB0 | Spec | This doc set is on main | | |
| MB1 | Shell | Both apps open the prod site full screen; payment-app links leave the app | App-bound domains | App Links (Digital Asset Links) |
| MB2 | Sign-in | Google/GitHub in a system browser sheet, one-time code back to the app, token kept in secure storage | Apple sign-in sheet + **Sign in with Apple** | Chrome Custom Tabs |
| MB3 | Device | Real haptics, contacts picker, only installed payment apps | `LSApplicationQueriesSchemes` | `<queries>` |
| MB4 | Push | Expense and settle-up notifications through FCM; a tap opens the expense | Apple push key in Firebase | Direct |
| MB5 | Share in | A shared photo opens the existing scanner path `/orgs?share=1` | Share Extension (Swift) | Image share intent |
| MB6 | Widget | "Overall, you owe ₹X" from `/balances` | WidgetKit (Swift) | Glance widget (Kotlin) |
| MB7 | Release | TestFlight + Play internal testing | App Store review | Data safety form |

## Decided
- Capacitor over the live site, not a SwiftUI/Kotlin rewrite (design §1). The owner reversed this in December 2026: native apps are in `apps/native` (MB10).
- Push goes through FCM on both platforms, with one sender beside `web-push.ts` (design §5).
- One app ID on both stores: `eco.marvel.spliteco`, named "SplitEco" (default; see risks Q1).

## Out of scope
Offline editing, Apple Pay/Google Pay, rebuilding screens natively, tablet layouts.

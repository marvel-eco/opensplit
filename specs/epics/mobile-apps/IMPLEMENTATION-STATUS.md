# Implementation status

| # | Milestone | State | PR |
|---|---|---|---|
| MB0 | Spec | Done | #42 |
| MB1 | Shell | Done | #46 |
| MB2 | Sign-in | Google in review (MB-3); Sign in with Apple waits on the Apple Developer account (MB-9) | |
| MB3 | Device features | Not started | |
| MB4 | Push | Not started | |
| MB5 | Share a bill in | Not started | |
| MB6 | Balance widget | Not started | |
| MB7 | Release | Not started | |

## Departures from design.md
- MB1: Universal Links / App Links files moved out of MB-2; they need the Apple Team ID and the signing fingerprint.
- MB2: Sign in with Apple split into its own task, MB-9. It cannot be built or tested without the owner's Apple Developer account, while Google sign-in can ship now.
- MB2: Android "Clear data" erases the encrypted session copy, so the mirror covers lost web view storage only (design §3).

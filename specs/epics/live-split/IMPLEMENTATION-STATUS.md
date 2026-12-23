# Open Split — Implementation Status

| Milestone | Task | State | PR | Notes / Departures |
|---|---|---|---|---|
| LS0 — the spec | `LS-1` | Done | #79 | Merged on `main` (`88fbbbb`) |
| LS1 — Schema, contracts & API | `LS-2` | Done | #80 | Merged on `main` (`8669ee3`) |
| LS2 — Group feed & Open Split UI | `LS-3` | Done | #81 | Merged on `main` (`99be337`) |
| LS3 — Realtime sync & push nudges | `LS-4` | Done | #82 | Merged on `main` (`123facf`) |
| LS3.1 — Participant-scoped notifications & claim rows | `LS-5` | In review | — | Unticked group members are excluded from Open split notifications, nudges, and `tap to claim` highlight |
| Receipt scanner overlay & capture animation | `LS-6` | In review | — | See below |

## LS-6 — the receipt scanner

- **Searching:** the camera fills the view with only "Point at the receipt" over it. No frame; the no-camera screen lost its viewfinder corners too.
- **Found:** a rounded outline hugs the paper and the rest is dimmed. It eases toward each detection (`QuadFollower` in `lib/receipt-overlay.ts`), holds through two missed looks (about a third of a second), and draws only while it is moving. One haptic tap the first time it locks on.
- **Capture:** the frame freezes and the paper straightens into a card (360 ms, `ReceiptPop`). A small crop is used for the animation; the full-size photo is made once the card has landed, so the actions under it wait a moment.
- **Reading:** the same card stays in place while a light passes down it; the items then fade in. An answer that arrives after the person has gone back is ignored.
- **Reduced motion:** cross-fades only, no travel and no sweep.
- **Also:** a torch button where the camera has one, and the corner-adjust handles now sit on the photo on narrow screens (they were stretched off it).
- **Unchanged:** auto-capture (RS-6), and the choice between "Read with AI" and attaching: reading still starts when the person asks.
- **Not yet checked on a real phone:** tested in Chromium with a fake camera.

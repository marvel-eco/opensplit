# Implementation status

| # | Milestone | Task | State | PR |
|---|---|---|---|---|
| OL0 | Tidy-ups | OL-1 | In review | |
| OL1 | Icon and colours | OL-2, OL-3 | Waiting for the owner's OK on the demo | |
| OL2 | Screens | OL-4, OL-5, OL-7 | Not started | |
| OL3 | Words | OL-6, OL-8 | Not started | |

## OL0 as built
- **Add expense** (`components/splits/add-expense-sheet.tsx`): the "Notes &
  receipt" page is now "Notes" and holds the notes box alone. A link already
  saved on an older expense is kept when that expense is edited, and the
  expense's own page still shows it.
- **Android add button**
  (`apps/mobile/plugins/native-device/android/.../NativeTabBar.java`): an
  `ExtendedFloatingActionButton` with the plus and "Add expense", tonal
  colours and Material 3's 16dp corners, 16dp from the edge and from the bar.
  The page sends `setTabBar({ compact })` as it scrolls
  (`compactAfterScroll` in `lib/native.ts`): icon only going down, icon and
  label going up or at the top, and open again on every tab change. The
  iPhone bar ignores `compact`.
- **Not run on a phone.** The Android change is compiled; the owner tests it
  from the CI build.

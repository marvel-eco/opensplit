# Implementation status

| # | Milestone | Task | State | PR |
|---|---|---|---|---|
| OL0 | Tidy-ups | OL-1 | In review | |
| OL1 | Icon and colours | OL-2, OL-3 | Waiting for the owner's OK on the demo | |
| OL2 | Screens | OL-4, OL-5, OL-7 | Not started | |
| OL3 | Words | OL-6, OL-8 | OL-6: In review; OL-8: Not started | |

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

## OL-6 as built
- **Menus** (`components/splits/opensplit-app.tsx`): "Import a group (CSV)",
  "Export group (CSV)" and, on the empty groups page, "Have an export from
  another app? Import it". The message after an import ends "balances match
  your file".
- **Import screen** (`components/splits/import-splitwise-sheet.tsx`): headed
  "Import a group (CSV)" and compares rows with "the file's totals". The steps
  for getting the file still name Splitwise, with "SplitEco is not affiliated
  with or endorsed by Splitwise." under them.
- **What an import writes** (`projects-worker/src/splits/router.ts`): a group
  with no name is "Imported group", and notes read "Imported from CSV". Rows
  imported earlier keep their old names and notes. A group's export downloads
  as `<group>_export.csv`; the format inside is the same.
- **Row wording**: "you get" and "your share" replace "you lent" and "you
  borrowed" on expense rows and events, and in the line under the events list.
  The number is still the net one, so someone who paid part of a bill sees
  their share less what they paid.
- **Groups list**: "Older settled groups are hidden."
- **Activity**: the amount under an expense goes through `formatCents`.
- **Site description** (`lib/app-config.ts`): "Split bills with friends and
  groups, scan receipts, and settle up." The page metadata uses it. The web
  app manifest has its own fixed description, which was already about
  splitting expenses and is unchanged.
- **People picker**: groups show their `GroupTypeArt`. The triangle cover had
  no other use and is gone from `kit.tsx`.
- **Still named**: the worker's file errors ("This doesn't look like a
  Splitwise export", "Rename one in Splitwise and export again", "Attach the
  CSV file exported from Splitwise") tell a person which file to use, and one
  API error names the `splitwise` export format.

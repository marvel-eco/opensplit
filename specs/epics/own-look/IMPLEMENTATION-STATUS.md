# Implementation status

| # | Milestone | Task | State | PR |
|---|---|---|---|---|
| OL0 | Tidy-ups | OL-1 | Done | #138 |
| OL1 | Icon and colours | OL-2, OL-3 | OL-2: In review; OL-3: Next. The owner approved the demo on 23 Dec 2026 | |
| OL2 | Screens | OL-4, OL-5, OL-7 | Not started | |
| OL3 | Words | OL-6, OL-8 | OL-6: Done (#139); OL-8: Not started | |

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

## OL-2 as built
- **The mark changed after a look at the stores.** The owner picked the split
  coin on black. A check of bill-splitting icons on Play and the App Store
  found about a dozen circles cut in two, so the coin gained a milled edge
  (14 notches) and the halves slide further along the cut. design.md section
  1 describes the first drawing; this is the one that shipped: radius 128 on a
  512 grid, cut 14 degrees off vertical, halves 32 apart and slid 60.
- **Master and renders.** `apps/mobile/assets/mark.svg` is the vector master.
  The five PNGs beside it were rendered from it, and `pnpm assets` produced
  the Android mipmaps and splash screens, the iOS icon and launch images, and
  `apps/mobile/icons/*.webp`.
- **Themed icon.** `ic_launcher.xml` and `ic_launcher_round.xml` carry a
  `<monochrome>` layer (`mipmap-*/ic_launcher_monochrome.png`). The generator
  drops that line; `apps/mobile/README.md` says to put it back.
- **Splash.** White in light mode and `#0E0F12` in dark, with the mark as a
  rounded tile in the middle: the same picture as the app's own launch screen,
  so there is no change of colour between the two. (Dark matches the palette
  OL-3 brings; until then the app's dark background is a shade lighter.)
- **Site.** `public/icons/*` are the new mark, full bleed. The service
  worker's cache name moved to `spliteco-v6` so installed copies fetch them.
- **In the app.** `brand-mark.tsx` draws the same coin; on launch the coin
  arrives whole and the halves part.
- **Not seen on a phone.** The Android app builds with the new resources. The
  launcher, themed icon and splash need a look on a device.

# Implementation status

| # | Milestone | Task | State | PR |
|---|---|---|---|---|
| OL0 | Tidy-ups | OL-1 | Done | #138 |
| OL1 | Icon and colours | OL-2, OL-3, OL-9 | OL-2: Done (#141); OL-3: Done (#143), then replaced by OL-9; OL-9: Done (#145) | |
| OL2 | Screens | OL-4, OL-5, OL-7 | OL-4: Done (#146); OL-5: Done (#147); OL-7: Not started | |
| OL3 | Words | OL-6, OL-8 | OL-6: Done (#139); OL-8: Not started | |
| OL4 | Found on the owner's phone | OL-10 to OL-20 | OL-10: Done (#148); OL-11: Done (#149); OL-12: Done (#150); OL-13: Done (#151); OL-14: Done (#152); OL-15: Done (#153); OL-16: Done (#154); OL-17: Done (#155); OL-18: Done (#156); OL-19: Done (#157); OL-20: In review | |

The owner chose the final design on 23 December 2026 from screenshots of the
built screens. design.md describes what shipped; the sections below marked
"superseded" describe steps on the way.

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

## OL-3 as built (superseded by OL-9)
- **Tokens by role** (`components/splits/sw-ui.tsx`): `--sw-main` /
  `--sw-on-main`, `--sw-accent`, `--sw-mark`, `--sw-accent-fill` /
  `--sw-on-accent-fill`, with the values in design.md section 2 for light and
  dark. Money is green `--sw-pos` and red `--sw-neg`. `--sw-teal` and
  `--sw-orange` remain as aliases of `--sw-main`; nothing in the app uses them.
- **How the old uses were mapped.** A teal or orange fill with white text
  became a main button with `--sw-on-main` text (in dark mode that is dark
  text on amber). A fill with nothing on it (progress, dots, switches, chart
  columns) became `--sw-mark`. Teal or orange text, borders and focus rings
  became `--sw-accent`. "Settle up" and "Add an expense" are the same main
  button.
- **White text on red** used white in both modes, which fails on the lighter
  dark-mode red. Those buttons take the page colour as their text.
- **One-offs.** Default avatar and group colours, icon tiles, the trip
  gradient, the wide-screen header tile (now the mark), the scanner's outline
  and crop handles (amber, on its always-black screen), the Android tab bar
  and add button, the Android widget, the push notification accent, and the
  old TWA manifest.
- **Contrast.** Every text token was computed against the page, both greys
  and the tint, in both modes: the lowest is 4.5:1 (green on the darker grey,
  light mode). Marks are at least 3.5:1.
- **Saved colours are left alone.** Avatar and group colours already stored
  on rows keep their value; only the defaults for new rows changed.
- **Checked** by running the app against a mocked API at 390px, light and
  dark (Home, Groups, a group, an expense, Add expense, Settle up, Activity,
  Account, Insights) and at 1100px light. The Android app builds. Nothing was
  seen on a phone.

## OL-16 as built
- **The picture** (`lib/person-avatar.ts`, `PatternAvatar` in `kit.tsx`):
  initials on one of six tints, picked from the person's id alone. The saved
  `avatarColor` is no longer drawn; it stays in the data. Two letters from
  30px, one below. Scripts without capitals give one character.
- **Id and name everywhere.** `seed` and `name` are required, so a photo and a
  tint can't go missing on one screen again. `PersonNamesContext` gives the
  real name where a row says "You" or a first name.
- "Just me", and a name with no letters, are `PersonIcon`. The letter circles
  in the wide header and in a new group are `PatternAvatar` too.
- The tiles in "Split by items" are neutral: they were washed in the person's
  saved colour, which no longer matches their picture.
- Pictures that come from Google are left as they are (the owner's choice),
  including the letters Google draws for accounts with no photo.

## OL-15 as built
- **Cause.** `.sw-root .overflow-y-auto` set `-webkit-overflow-scrolling:
  touch`. On iOS that makes a scroller a stacking context, so the picker's
  `z-[85]` counted only inside the form's scrolling part and the chips, which
  come later and are positioned, were painted over it. The property is gone;
  iOS has scrolled with momentum without it since 13.
- `PeoplePicker` now sits beside the Add expense sheet, like the scanner and
  the receipt viewer, and the chips and keypad are invisible while it is open.
- Reproduced and checked in Chromium by giving scrollers the same stacking
  context. Not seen on an iPhone.

## OL-20 as built
- Main buttons are black on Light and white on Gray and Black. `--sw-main`,
  `--sw-on-main`, `--sw-accent` and `--sw-link` changed; the sheen is gone.
- Links have no colour of their own now, so a rule in `sw-ui.tsx` underlines
  every `text-[var(--sw-link)]` that is not bold.
- Pop-up and side-panel title bars, and a computer's top bar, were the main colour; they are the card
  colour now, so a dark screen has no white strip across it.
- The Android widget's name and the native Add button match, from the next
  app build.

## OL-19 as built
- Appearance offers System, Light, Gray and Black. Gray is what was Dark, a
  step darker (`#1A1B1D`, was `#222326`), and is still saved as "dark", so
  nobody's choice changes. Black is Gray's tokens with a `#000000` page.
- System on a dark phone is Gray. So are the launch pictures (web, Android,
  iOS): they are drawn before the choice can be read, so with Black chosen the
  page goes from Gray to Black once as it opens.
- `lib/app-theme.ts` holds the page colours; `globals.css` repeats them, so
  change both together.

## OL-9 as built
- Dark mode's page is matte grey `#222326` (until OL-19); the dark splash and the browser's
  theme colour match.
- Until OL-20, `--sw-main` is gold `#D9B04A`, and every element with the exact class
  `bg-[var(--sw-main)]` wears `--sw-main-sheen`. Hover and translucent uses
  stay flat.
- `--sw-mark`, `--sw-tint` and `--sw-accent-fill` are neutral. The two-way
  switches inside sheets use the text colour.
- Icon tiles on notifications, payments, invites and joining are one colour.
- The Android bar, add button, widget and push accent follow.

## OL-13 as built
- **Screen** (`email-settings.tsx`, `google-settings.tsx`): an email that is
  on the account is shown with no field for another, and nothing is offered
  while it isn't known yet whether one is linked.
- **Server** (`identity-worker`): both email steps answer 409 `email_linked`
  when the account has an email; linking a second Google account answers 409
  `google_linked`. "Continue with Google" with another Google account that has
  the account's verified email still signs in, and links nothing.
- **Still possible:** unlinking Google, and then linking another. An email
  can't be removed or changed by the person.

## OL-4 as built (the keypad)
- `components/splits/add-expense-sheet.tsx`: the amount field has
  `inputMode="none"` and is typed from `AMOUNT_KEYS` through
  `pressAmountKey`, which runs the same `sanitizeAmountInput` as typing.
  The keypad and "Save expense" show for coarse pointers; the header's tick
  shows for fine ones.
- The old bottom bar is gone: date, event, repeat and notes are chips above
  the keypad, and the camera is on the description field. The page for
  picking a group from that bar is no longer reachable; the button at the top
  opens the picker, which does the same.
- Checked by typing a sum, deleting a digit and saving against a mocked API:
  the request carried the right amount and the same fields as before.

## OL-14 as built (the owner chose "Personal", with Add on the right)
- **The bar** (`opensplit-app.tsx`): five places, with Personal in the
  middle. It opens the Personal group, made on first open as before, and is
  the marked tab there. It has no back button, and Back goes Home. The row on
  Home is gone.
- **Add** is a gold "+ Add expense" pill just above the bar's right end, on
  both looks. It shrinks to its plus when the page scrolls down and opens on
  the way up or on another page (`compactAfterScroll`, shared with the apps' bar).
  Rows pass under it while scrolling; the last one scrolls clear of it.
- The iPhone app's own bar gets the fifth tab too. That was not run.

## OL-5 as built
- **Home** (`opensplit-app.tsx`, `home-insights.tsx`): the mark and name at
  the top, an Insights button beside the bell, no Insights row, and no line
  under the top on Home.
- **Group page**: round category discs (`CategoryTile` in `kit.tsx`), an
  outlined "Settle up", and the "Open split" and "Events" chips only when
  there is something behind them. A group's first event is made from its
  settings or while adding an expense.
- **The bar**: `iosLook` picks the floating bar with a round Add beside it,
  or the docked bar with Add raised in the middle. `hasNativeTabBar` is true
  only in the iPhone app, so the Android app shows the docked bar.
- **Pictures**: `group-type-art.tsx` is a gradient tile with an icon;
  `PatternAvatar` is a gradient circle (until OL-16).
- **Not seen on a phone.** Checked in Chromium as a touch phone with Android
  and iPhone user agents, light and dark, against a mocked API.

## OL-18 as built
- **Rows** (`lib/activity-rows.ts`, `ActivityLine` in `opensplit-app.tsx`):
  day headings, then 56px rows laid out like the group page. Wide screens use
  the same list. OL-12's loading, failed and empty states stay.
- **The response** (`SplitActivityItem`): the expense's name and category,
  what you owe or get back on it, and who paid whom. All optional. From an
  older worker the page goes by the loaded expense and the sentence, as
  before.
- **Payments** are the payer's: `actorUserId` was whoever recorded them.
- **Comments** come through their expense, with the groups you joined in other
  accounts included. Only groups you are in now, and no deleted expenses.
- An open split shows its total: it counts in no balance yet.

## OL-12 as built
- `components/splits/opensplit-app.tsx`: the money and the time share one
  line, the tile is 34px and the padding is smaller, so a one-line row is
  54px and was 83px.
- `ActivitySkeleton` shows until both the activity and the expenses it
  describes have loaded once. Before, rows came up with a receipt icon and
  changed when the expenses arrived. A failed load has its own message.
- Checked in Chromium against a mocked API: light, dark, 320px wide, loading,
  empty and failed.

## OL-10 as built
- `components/splits/add-expense-sheet.tsx`: `typingText` is true while the
  description has focus. On touch screens the keypad and the chips above it
  are hidden then, and "Save expense" stays.
- Checked in Chromium as a touch phone against a mocked API: hidden while
  typing, back after tapping the amount, and Save works in one tap from the
  description. The phone's own keyboard was not seen.

## OL-11 as built
- **One picture** (`components/splits/splash-picture.tsx`): `LaunchScreen` and
  `Splash` both draw it, with the mark at the exact centre. `BrandMark beat`
  closes and parts the coin's halves once and leaves the tile still. `Splash`
  decides whether to show on its first render, so no frame of the app comes
  between the two.
- **The chosen theme** (`lib/app-theme.ts`): a script in `<head>` copies
  `opensplit.theme` to `<html data-sw-theme>`, and `.sw-root` follows it when
  it has no `data-theme` of its own. Sign-in and the other pages now follow
  the choice too. The page behind is the same colour (`globals.css`).
- **iPhone launch images** (`lib/startup-images.ts`, `public/splash/`): 13
  portrait sizes, light and dark, rendered from `apps/mobile/assets/mark.svg`.
  iOS picks by the phone's setting; it cannot know the choice made in the app.
- **Their names** (OL-17) have no "@": Cloudflare served those only after a
  redirect to "%40", which iOS might not follow when it fetches them.
- The manifest and the service worker are unchanged: a manifest has one
  background colour, and no cached file changed.
- **Not seen on an iPhone.** Checked in Chromium frame by frame. An app
  already on a home screen may need removing and adding again to get the
  launch image.
- OL-21: every "Are you sure?" goes through `confirmDialog()` (`lib/confirm.ts`), drawn by one `ConfirmHost`: an iPhone alert, a Material dialog on Android, a card on a desktop. It replaces the boxes that opened inside pages and the browser's prompt for deleting an account. `SwModal` is a bottom sheet you can pull down on a phone and a centred card on a wider window. Messages are a floating pill at the top, clear of the bars and the keyboard. The bevelled 4px buttons, fields and menus are rounded.
- OL-22: people typed into "Add people" stay in the list under "Added", ticked, in both Create group and Add expense; before, a new name went only to the page behind (or a chip) and seemed lost. Group settings no longer repeats the member list: its Members row says how many have not joined and opens the Members page, which now has the PS-9 ways to bring someone in (match a friend, give a number, share their link) beside balance and Remove.
- OL-23: search and the top-bar buttons look like the device's own (`html[data-look]`, from `lib/device-look.ts`). iPhone: a grey search capsule with a round close button, and neighbouring buttons in one glass capsule. Android: Material's search view with a back arrow, and bare icons. Elsewhere: as before, with a quieter search. They are drawn by the page in each platform's style, not by the system, so installed apps get them without a new build. The search box was also cut off under the status bar, where `StatusBarFill` paints over whatever touches it; it and every phone header now keep clear. `--sw-pos` (green) is left for money and for "done" states: 80 uses on buttons, chips, links and icons now take the text or main colour.

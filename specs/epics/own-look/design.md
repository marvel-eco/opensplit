# Design

## 1. Icon
A circle (the coin) cut along a line 14 degrees off vertical. The halves are
pulled 36 units apart on a 512 grid and slid 14 units along the cut, left half
down and right half up. Left half amber `#F5A524`, right half light amber
`#FFC857`, on black `#000000`. A faint inner arc on each half marks the rim.
No letters and no currency sign, so it reads the same in every country.

It has to survive three things Android does to an icon: masking to a circle,
squircle or rounded square (the mark sits inside the middle 66%), shrinking to
24 px (two shapes and a gap, nothing finer), and the single-colour themed
icon (both halves in one colour, the right one at 72% strength).

Places it lives: `apps/web-console-next/public/icons/*`, the Android
`mipmap-*` folders and adaptive icon XML, the iOS asset catalog, the splash
images, and `components/splits/brand-mark.tsx`.

## 2. Colours
The owner saw black and amber on the real screens (OL-3) and asked for it
quieter. What shipped (OL-9):

| Role | Light | Dark |
|---|---|---|
| Page | `#FFFFFF` | `#1A1B1D` (Gray) or `#000000` (Black) |
| Text | `#14161A` | `#EDEDED` |
| Main button | `#14161A`, white text | `#EDEDED` (Gray) or `#FFFFFF` (Black), dark text |
| Links (underlined), outline buttons | `#14161A` | `#EDEDED` |
| Marks (bars, switches, chart lines) | `#14161A` | `#EDEDED` |
| You are owed | `#1E7A34` | `#86C49A` |
| You owe | `#B3261E` | `#E8908A` |

The tokens in `components/splits/sw-ui.tsx` are named for what they do:
`--sw-main` and `--sw-on-main` (filled main buttons), `--sw-accent` (accent
text, links, outline buttons, the focus ring), `--sw-mark` (marks with no text
on them), `--sw-accent-fill` (quiet selected fills).

**Solid is for main buttons only**: Save, the tick, Add, Record are black on
Light and white on Gray and Black (OL-20; they were gold with a sheen). The
amber is the logo's alone. Small buttons are outlined, and links are underlined. Marks, tints and icon tiles are plain. Every text
pair is at least 4.5:1.

## 3. Add expense
It keeps its simple shape and gets a keypad of its own (OL-4). Top to bottom:
who it is split with (one button that opens the picker), the currency as a
labelled chip, the amount, what the split means for you, what it was for with
the category and a camera for scanning, "Paid by" and "Split" as two buttons,
a row of chips for date, event, repeat and notes, the keypad with the four
sums on it, and "Save expense". With a mouse and keyboard there is no keypad.

The owner turned down two other versions first: an amount-first form with
full-width rows, and the old layout with softer shapes.

## 4. Home, group page and groups list
The owner asked for these to stay as they were, with small changes (OL-5):
- **Home**: the top shows the app's mark and name, not "Home", and Insights
  is a button beside the bell. The balance and the graph are untouched.
- **Group page**: the old layout. Category icons are round discs in the
  category's own colour. "Settle up" is an outline button. The "Open split"
  and "Events" chips show only when there is an open split or an event.
- **Groups list**: unchanged.

## 5. The bar
Add is not one of the tabs (OL-5). On iPhone the website shows a floating bar
with a round Add button beside it; on Android and every other phone it shows
a flat bar docked to the bottom edge with Add raised out of its middle. The
iPhone app keeps the system tab bar (MB-10). The Android app shows the page's
docked bar, so its Material bar (MB-21) is unused.

## 6. Pictures
Groups are a soft gradient tile with one white icon for the kind of group.
People without a photo are their initials on a soft tint of their own (OL-16). The
old animated group scenes and the wave avatars are gone.

## 7. Wide screens
Not started (OL-7): a white header, one main button colour, rounded pop-ups.

## 8. Words
"Import a group (CSV)" and "Export group (CSV)". The import screen still says
which apps' exports it reads, since that is an instruction, and adds that
SplitEco is not affiliated with them. Activity amounts use the currency's own
symbol through `formatCents`.

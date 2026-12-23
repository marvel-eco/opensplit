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
The tokens in `components/splits/sw-ui.tsx` are named for what they do, since
one colour can no longer be both a button and a link: `--sw-main` and
`--sw-on-main` (filled buttons), `--sw-accent` (accent text, links, selected
borders, the focus ring), `--sw-mark` (accent marks with no text on them:
bars, dots, switches, chart lines), `--sw-accent-fill` and
`--sw-on-accent-fill` (tinted fills). `--sw-teal` and `--sw-orange` stay as
aliases of `--sw-main` so older code keeps working. Hard-coded copies in other
files are replaced with the tokens.

| Role | Light | Dark |
|---|---|---|
| Page | `#FFFFFF` | `#0E0F12` |
| Text | `#14161A` | `#F2F3F5` |
| Main button | `#14161A`, white text | `#F5A524`, `#14161A` text |
| Accent fill (selected, add button) | `#FFE2A8`, `#3D2A00` content | `#4A3606`, `#FFDFA0` content |
| Accent text and links | `#8A5A00` | `#FFC857` |
| Accent marks | `#B87400` | `#F5A524` |
| You are owed | `#1E7A34` | `#81C995` |
| You owe | `#B3261E` | `#F28B82` |
| Tint | `#FFF4DC` | `#2A2212` |

Amber is never text on white: it fails contrast there. It is a fill with dark
content on it, or the darker `#8A5A00` when it has to be text. Every text pair
in the table is at least 4.5:1.

"Settle up" is a main button like any other, not a second colour.

## 3. Add expense
Top to bottom: the amount, large, with its currency; what it was for, with the
category beside it; "Split with" and the people; then two rows that each open
their own page: **Who paid** (You) and **How to split** (Equally, 3 people).
Date, group, event, repeat, receipt scan and notes stay in the bar at the
bottom.

## 4. Group page and groups list
Expenses are grouped under a date heading ("Today", "Mon 21 Dec") instead of a
stacked month and day beside each row. Category icons are round and solid.
The right-hand side says "you get ₹1,000" or "your share ₹800". The groups
list shows one balance per group on the right, with no per-person lines.

## 5. Wide screens
A white header with the split-coin mark, one main button colour, and pop-ups
with the same rounded corners as the phone sheets.

## 6. Words
"Import a group (CSV)" and "Export group (CSV)". The import screen still says
which apps' exports it reads, since that is an instruction, and adds that
SplitEco is not affiliated with them. Activity amounts use the currency's own
symbol through `formatCents`.

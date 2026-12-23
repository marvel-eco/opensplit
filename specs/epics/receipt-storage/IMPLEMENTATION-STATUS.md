# Status

| Milestone | State |
|---|---|
| RS0 — the spec | in review |
| RS1 — safe caps | backlog |
| RS2 — photos in R2 | in review (new photos to R2; served through the existing JSON image route with cache headers) |
| RS3 — move old receipts | in review (POST /admin/bills/move-to-r2, run by the owner after deploy) |
| RS4 — quotas and cleanup | in review (RS-5): the 250 MB allowance, 100 scans a day, unsplit bills expiring after 90 days as a setting, and a daily sweep of orphaned photos |

## RS4 as built (RS-5)
- **100 scans a day.** `POST /scan` counts each AI read per person per UTC day
  in `split_scan_counts` and answers 429 `rate_limited` past 100, before the
  model is called. The 30-an-hour limit stays. Account → Bills shows "12 of 100
  scans used today". Attaching a photo without a scan doesn't count.
- **Unsplit bills expire after 90 days.** Account → Bills has a switch, on by
  default. A bill gets one notification (`bill_expiring`, a new type people can
  turn off) 7 days ahead, and is deleted only once it is 90 days unsplit *and*
  that notice is 7 days old. So a bill that is already older than 90 days when
  this ships still gets a full week. In its last week the bill's row says
  "expires in 3 days".
- The 90 days count from when a bill last became unsplit: unlinking it, or
  deleting its expense and keeping the receipt, starts them again
  (`split_bills.pending_since`).
- Turning the switch off or on forgets earlier warnings, so switching it back
  on warns again before anything goes.
- **Orphan sweep.** The same daily job lists the bucket and deletes photos no
  bill row points at, once they are a day old (a save writes the photo before
  its row).
- **The cron.** The projects worker has its first scheduled handler
  (`src/splits/scheduled.ts`), run at 21:17 UTC on stage and prod
  (`triggers` in `wrangler.template.jsonc`). It logs one `bills.sweep` line
  with what it did.
- Migration `400_opensplit_bill_limits`. The worker can deploy before it has
  run: scans are then let through uncounted, bills list without expiry dates,
  the switch answers 503, and the daily job logs a failure and tries again the
  next day.

## Departures from design.md
- **No `split_user_storage` counters.** Storage used is `SUM(image_bytes)`
  over a person's bills, as RS-3 built it, so there is nothing to drift and
  nothing for the nightly job to recompute. Only scans needed a counter.
- **The scan day is UTC**, not the person's own midnight.
- **The sweep reads 20,000 photos a run.** Past that it logs `truncated` and
  the rest are not swept. Fine at today's size; it needs a saved cursor before
  the bucket grows past that.

## Still to do
- Thumbnails in D1 (`thumb`): the Bills list still loads each photo to draw
  its thumbnail.
- The scan sheet's warning when less than 10% of storage is left.

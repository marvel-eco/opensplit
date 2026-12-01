# Risks and open questions

## Owner calls
1. ~~Quota per person~~: **250 MB**, decided 2026-12-01.
2. ~~Daily AI scans~~: **100**, decided 2026-12-01.
3. ~~Pending-bill expiry~~: 90 days by default, as a per-person setting that can be turned off, decided 2026-12-01.
4. Still open: When an expense is deleted, should its receipt go after 30 days, or stay in the person's Bills?

## Risks
- Writing to R2 and then D1 isn't atomic. If D1 fails, the R2 object is orphaned until the daily sweep catches it.
- The backfill reads large rows, so it needs batches of about 20 to stay under the 30-second query and Worker limits.
- Quota counters can drift. The nightly sweep recomputes them from `SUM(image_bytes)`.

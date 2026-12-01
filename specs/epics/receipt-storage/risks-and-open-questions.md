# Risks and open questions

## Owner calls
1. Quota per person: is **250 MB** right? A paid tier could raise it later.
2. Daily AI scans: is **100** right? This is the real cost limit.
3. Should pending bills expire after **90 days**, or be kept forever?
4. When an expense is deleted, should its receipt go after 30 days, or stay in the person's Bills?

## Risks
- Writing to R2 and then D1 isn't atomic. If D1 fails, the R2 object is orphaned until the daily sweep catches it.
- The backfill reads large rows, so it needs batches of about 20 to stay under the 30-second query and Worker limits.
- Quota counters can drift. The nightly sweep recomputes them from `SUM(image_bytes)`.

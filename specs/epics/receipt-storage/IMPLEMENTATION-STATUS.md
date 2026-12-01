# Status

| Milestone | State |
|---|---|
| RS0 — the spec | in review |
| RS1 — safe caps | backlog |
| RS2 — photos in R2 | in review (new photos to R2; served through the existing JSON image route with cache headers) |
| RS3 — move old receipts | in review (POST /admin/bills/move-to-r2, run by the owner after deploy) |
| RS4 — quotas and cleanup | partly in review: 250 MB allowance (413 quota_exceeded), GET /bills/usage, usage line in Account → Bills. Still to do: 100 scans/day, pending-bill expiry, orphan sweep, D1 thumbs |

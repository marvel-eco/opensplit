# Implementation plan

1. **RS-1: spec.** This doc set and the task contracts.
2. **RS-2: safe caps.** Set `SPLIT_BILL_IMAGE_MAX_BYTES` to 1.5 MB. The phone retries at a smaller size when a photo is too big. The server checks that the whole row stays under 1.9 MB and returns 413 with a clear message. Add a test for the boundary. This ships on its own and fixes the 500s.
3. **RS-3: R2.** Add the bucket binding, a migration for `image_key`, `image_bytes` and `thumb`, and have `saveBill` write to R2 first and then D1. Add the binary image routes with cache headers, `thumb` in the list, and the web app's thumbnail and viewer reading from them.
4. **RS-4: backfill.** An admin-only, idempotent, batched route copies each D1 `image` to R2, sets `image_key` and `thumb`, then empties `image`. It's run by the owner.
5. **RS-5: quotas and cleanup.** Add the `split_user_storage` counters, a 413 `quota_exceeded` error and a 429 for the daily scan limit, a usage line in Account → Bills, pending-bill expiry with a notification, and the daily orphan sweep cron.

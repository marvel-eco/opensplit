# Design

## The numbers
| | Limit | Source |
|---|---|---|
| D1 row / string / BLOB | 2,000,000 bytes | Cloudflare D1 limits |
| D1 database | 10 GB (paid), can't be raised | Cloudflare D1 limits |
| R2 storage | $0.015 per GB-month; 10 GB free | R2 pricing |
| R2 writes / reads | $4.50 per million / $0.36 per million; 1M / 10M free each month | R2 pricing |
| R2 egress | free | R2 pricing |

At a 250 MB quota, 1,000 heavy users would store 250 GB in R2, which costs about $3.75 a month. Storage is cheap. What actually costs money is the AI scan (Anthropic), so the limit that matters for spend is **scans per day**, not bytes.

## Rules (owner-confirmed 2026-12-01)
- **Per photo:** the phone shrinks it to a 1600px long edge at JPEG q0.8 (about 150–400 KB). If the result is still over 1 MB, it retries at 1280px and q0.7. The server refuses anything over **1.5 MB** decoded with a 413 "Photo too large".
- **Per person:** **250 MB** of receipts (about 700 photos). When it's full, the app says so and points to deleting old bills. Expenses never break when a photo can't be saved; the photo just isn't attached.
- **Scans per day:** **100 AI reads** a day per person. Plain "attach photo" doesn't count toward it.
- **Pending bills** (scanned with "Split later" and never split) expire after **90 days** by default, with a notification 7 days before. This is a setting each person can turn off in Account → Bills. Receipts on expenses stay for as long as the expense exists.
- **Storage left is always visible:** Account → Bills shows "X MB of 250 MB used · Y MB left" with a bar, and the scan sheet warns when less than 10% is left.
- **No count limit** beyond the existing list page of 500. Size and scan limits cover abuse; a count limit would only annoy people.

## Storage shape
- An R2 bucket `opensplit-receipts`, with keys `bills/{ownerUserId}/{billId}.jpg`.
- `split_bills` gains `image_key`, `image_bytes` and `thumb` (a 96px JPEG data URL of about 4–8 KB, made on the phone at save time). `image` is emptied after the backfill.
- `GET /bills/{id}/image` and `/expenses/{id}/receipt/image` stream the binary with `Cache-Control: private, max-age=31536000, immutable` and an ETag. The web app turns them into a `blob:` URL, which the CSP already allows.
- `listBills` returns `thumb`, so the Bills list makes one call and no longer fetches each image.
- `split_user_storage(user_id, bytes, scans_today, scans_day)` holds the quota counters, updated in the same batch as the bill insert or delete.
- A daily cron deletes R2 objects with no bill row. A deleted expense's receipt is either deleted with it (the default checkbox) or returned to Bills as unsplit, so nothing is left linked to a deleted expense.

## Alternative rejected
**Keep images in D1 and shard across databases.** That's more moving parts than R2, it still runs into the 2 MB row limit, and it uses up D1 capacity that expenses need.
**Cloudflare Images.** It handles resizing well, but it's priced per image stored and served, and the phone already resizes, so it adds cost without adding much.

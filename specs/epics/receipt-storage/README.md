# RS: Receipt storage

Receipt photos are stored inside D1 as base64 data URLs (`split_bills.image`). That approach has two limits:

1. **Per row.** D1 caps a row at 2,000,000 bytes. The API accepts images up to 2 MiB *decoded*, which is about 2.8 MB as base64. So any photo over about 1.45 MB decoded fails to insert with a 500. Phone scans are shrunk to 1600px JPEG q0.85, which keeps most of them at 200–500 KB, but a detailed long receipt can go over.
2. **Whole database.** D1 caps a database at 10 GB on the paid plan, and that limit can't be raised. Receipts share it with every expense, group and comment. At about 350 KB a receipt, roughly 28,000 receipts would fill the app's database.

This epic caps sizes right away, moves photos to R2, and gives each person a quota.

Documents: [design](design.md) · [implementation plan](implementation-plan.md) · [risks and open questions](risks-and-open-questions.md) · [status](IMPLEMENTATION-STATUS.md)

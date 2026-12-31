import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { manifest } from "@saas/db";
import { D1ApiAdapter } from "@saas/db/runner";

// SplitEco payment requests: 460_opensplit_payment_requests (PQ-1).

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_ROOT = resolve(__dirname, "../../..", "packages/db/src/migrations");
const ID = "460_opensplit_payment_requests";

describe(ID, () => {
  it("is registered under projects with the up.sql's checksum", () => {
    const entry = manifest.migrations.find((m) => m.id === ID);
    expect(entry).toMatchObject({ context: "projects", path: `${ID}/up.sql` });
    expect(entry!.checksum).toBe(createHash("sha256").update(readFileSync(resolve(MIGRATIONS_ROOT, `${ID}/up.sql`))).digest("hex"));
  });

  it("applies after every earlier migration, is idempotent, and keeps one open request per pair and currency", () => {
    const db = new DatabaseSync(":memory:");
    const up = readFileSync(join(MIGRATIONS_ROOT, `${ID}/up.sql`), "utf8");
    for (const m of manifest.migrations) {
      for (const s of D1ApiAdapter.splitStatements(readFileSync(join(MIGRATIONS_ROOT, m.path), "utf8"))) db.exec(s);
    }
    for (const s of D1ApiAdapter.splitStatements(up)) db.exec(s);
    const add = (id: string, state: string, currency = "INR") =>
      db
        .prepare(
          `INSERT INTO split_payment_requests (id, code, org_id, created_by, person_user_id, kind, currency, amount_cents, whole_cents, state, created_at, shared_at)
           VALUES (?, ?, 'o', 'usr_a', 'frn_b', 'ask', ?, 100, 100, ?, 'now', 'now')`,
        )
        .run(id, `code-${id}`, currency, state);
    add("1", "confirmed");
    add("2", "cancelled");
    add("3", "sent");
    add("4", "opened", "USD");
    expect(() => add("5", "said_paid")).toThrow(/UNIQUE/);
  });
});

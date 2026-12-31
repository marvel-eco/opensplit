import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { manifest } from "@saas/db";
import { D1ApiAdapter } from "@saas/db/runner";

// SplitEco splits without a group: 450_opensplit_ungrouped_splits (UG-2).

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_ROOT = resolve(__dirname, "../../..", "packages/db/src/migrations");
const ID = "450_opensplit_ungrouped_splits";

describe(ID, () => {
  it("is registered under projects with the up.sql's checksum", () => {
    const entry = manifest.migrations.find((m) => m.id === ID);
    expect(entry).toMatchObject({ context: "projects", path: `${ID}/up.sql` });
    expect(entry!.checksum).toBe(createHash("sha256").update(readFileSync(resolve(MIGRATIONS_ROOT, `${ID}/up.sql`))).digest("hex"));
  });

  it("applies after every earlier migration, is idempotent, and adds its three indexes", () => {
    const db = new DatabaseSync(":memory:");
    for (const m of manifest.migrations) {
      for (const s of D1ApiAdapter.splitStatements(readFileSync(join(MIGRATIONS_ROOT, m.path), "utf8"))) db.exec(s);
    }
    for (const s of D1ApiAdapter.splitStatements(readFileSync(join(MIGRATIONS_ROOT, `${ID}/up.sql`), "utf8"))) db.exec(s);
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>).map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(["idx_split_expense_shares_user", "idx_split_expense_payers_user", "idx_split_settlements_to"]));
  });
});

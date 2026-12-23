import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { manifest } from "@saas/db";
import { D1ApiAdapter } from "@saas/db/runner";

// SplitEco bills: 290_opensplit_bills.

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_ROOT = resolve(__dirname, "../../..", "packages/db/src/migrations");
const ID = "290_opensplit_bills";

describe("290_opensplit_bills", () => {
  it("is registered under projects, right after 280, with the up.sql's checksum", () => {
    const ids = manifest.migrations.map((m) => m.id);
    const entry = manifest.migrations.find((m) => m.id === ID);
    expect(entry).toMatchObject({ context: "projects", path: `${ID}/up.sql` });
    expect(entry!.checksum).toBe(
      createHash("sha256").update(readFileSync(resolve(MIGRATIONS_ROOT, `${ID}/up.sql`))).digest("hex"),
    );
    expect(ids.indexOf(ID)).toBe(ids.indexOf("280_opensplit_notifications") + 1);
  });

  it("applies after every earlier migration and is idempotent", () => {
    const db = new DatabaseSync(":memory:");
    for (const m of manifest.migrations) {
      for (const s of D1ApiAdapter.splitStatements(readFileSync(join(MIGRATIONS_ROOT, m.path), "utf8"))) db.exec(s);
    }
    for (const s of D1ApiAdapter.splitStatements(readFileSync(join(MIGRATIONS_ROOT, `${ID}/up.sql`), "utf8"))) db.exec(s);
    // split_bill_settings comes later, with 400_opensplit_bill_limits (RS-5).
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'split_bill%' ORDER BY name").all();
    expect(tables.map((t) => (t as { name: string }).name)).toEqual(["split_bill_settings", "split_bills"]);
  });
});

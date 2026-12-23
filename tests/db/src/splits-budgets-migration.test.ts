import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { manifest } from "@saas/db";
import { D1ApiAdapter } from "@saas/db/runner";

// SplitEco budgets: 440_opensplit_budgets (BG-2).

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_ROOT = resolve(__dirname, "../../..", "packages/db/src/migrations");
const ID = "440_opensplit_budgets";

describe("440_opensplit_budgets", () => {
  it("is registered under projects with the up.sql's checksum", () => {
    const entry = manifest.migrations.find((m) => m.id === ID);
    expect(entry).toMatchObject({ context: "projects", path: `${ID}/up.sql` });
    expect(entry!.checksum).toBe(
      createHash("sha256").update(readFileSync(resolve(MIGRATIONS_ROOT, `${ID}/up.sql`))).digest("hex"),
    );
  });

  it("applies after every earlier migration, is idempotent, and keeps one budget per person, category and currency", () => {
    const db = new DatabaseSync(":memory:");
    for (const m of manifest.migrations) {
      for (const s of D1ApiAdapter.splitStatements(readFileSync(join(MIGRATIONS_ROOT, m.path), "utf8"))) db.exec(s);
    }
    for (const s of D1ApiAdapter.splitStatements(readFileSync(join(MIGRATIONS_ROOT, `${ID}/up.sql`), "utf8"))) db.exec(s);
    const cols = db.prepare("PRAGMA table_info(split_budgets)").all() as Array<{ name: string; pk: number }>;
    expect(cols.map((c) => c.name)).toEqual(["user_id", "category", "currency", "limit_cents", "updated_at"]);
    expect(cols.filter((c) => c.pk > 0).map((c) => c.name)).toEqual(["user_id", "category", "currency"]);
    const add = db.prepare("INSERT INTO split_budgets (user_id, category, currency, limit_cents, updated_at) VALUES (?, ?, ?, ?, ?)");
    add.run("usr_a", "food", "INR", 600000, "2026-12-23T00:00:00.000Z");
    add.run("usr_a", "all", "INR", 100_000_000_000, "2026-12-23T00:00:00.000Z");
    add.run("usr_a", "food", "USD", 100, "2026-12-23T00:00:00.000Z");
    expect(() => add.run("usr_a", "food", "INR", 1, "2026-12-23T00:00:00.000Z")).toThrow();
  });
});

import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { manifest } from "@saas/db";
import { createSqlExecutor, type D1Binding } from "@saas/db/d1";
import { createIdentityRepository } from "@saas/db/identity";
import { D1ApiAdapter } from "@saas/db/runner";

// Profile pictures: 270_identity_user_avatar adds identity_users.avatar_url.

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_ROOT = resolve(__dirname, "../../..", "packages/db/src/migrations");
const ID = "270_identity_user_avatar";
const sqlOf = () => readFileSync(resolve(MIGRATIONS_ROOT, `${ID}/up.sql`), "utf8").replace(/--.*$/gm, "");

function migrated(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const m of manifest.migrations) {
    for (const s of D1ApiAdapter.splitStatements(readFileSync(join(MIGRATIONS_ROOT, m.path), "utf8"))) db.exec(s);
  }
  return db;
}

function d1Over(db: DatabaseSync): D1Binding {
  return {
    prepare(query: string) {
      let bound: unknown[] = [];
      const statement = {
        bind(...values: unknown[]) {
          bound = values;
          return statement;
        },
        all<T>() {
          return Promise.resolve({ results: db.prepare(query).all(...(bound as never[])) as T[], success: true });
        },
      };
      return statement;
    },
  } as unknown as D1Binding;
}

const USER = "00000000-0000-4000-8000-000000000970";

describe("270_identity_user_avatar", () => {
  it("is registered under identity, right after 260, with the up.sql's checksum", () => {
    const ids = manifest.migrations.map((m) => m.id);
    const entry = manifest.migrations.find((m) => m.id === ID);
    expect(entry).toMatchObject({ context: "identity", path: `${ID}/up.sql` });
    expect(entry!.checksum).toBe(
      createHash("sha256").update(readFileSync(resolve(MIGRATIONS_ROOT, `${ID}/up.sql`))).digest("hex"),
    );
    expect(ids.indexOf(ID)).toBe(ids.indexOf("260_identity_delegation_access") + 1);
  });

  it("adds one nullable column and nothing else", () => {
    const sql = sqlOf();
    expect(sql.trim()).toBe("ALTER TABLE identity_users ADD COLUMN avatar_url TEXT;");
  });

  it("round-trips through the identity repository, and only-if-unset never overwrites", async () => {
    const db = migrated();
    db.prepare("INSERT INTO identity_users (id, email, email_lower) VALUES (?, ?, ?)").run(USER, "a@b.test", "a@b.test");
    const exec = createSqlExecutor(d1Over(db));
    const repo = createIdentityRepository(exec);

    const before = await repo.getUserById(USER);
    expect(before.ok && before.value.avatarUrl).toBeNull();

    const at = new Date("2026-11-29T00:00:00.000Z");
    const seeded = await repo.updateUserProfile(USER, { avatarUrl: "https://x.test/1", avatarOnlyIfUnset: true, updatedAt: at });
    expect(seeded.ok && seeded.value.avatarUrl).toBe("https://x.test/1");

    const kept = await repo.updateUserProfile(USER, { avatarUrl: "https://x.test/2", avatarOnlyIfUnset: true, updatedAt: at });
    expect(kept.ok && kept.value.avatarUrl).toBe("https://x.test/1");

    const cleared = await repo.updateUserProfile(USER, { avatarUrl: null, updatedAt: at });
    expect(cleared.ok && cleared.value.avatarUrl).toBeNull();
  });
});

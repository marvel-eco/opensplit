#!/usr/bin/env node
// Runs the real API on this machine for the native apps: the edge and the
// Workers it needs, over one local D1. Nothing here talks to stage or prod.
//
//   node apps/native/dev/local-api.mjs            start on :8787
//   node apps/native/dev/local-api.mjs --reset    wipe the local database first
//
// Sign-in codes come back in the login response (DEBUG_DELIVERY). Texted codes
// come from local-sms.mjs, on the next port up, and are always 123456.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { jwk, PROJECT, serveSms } from "./local-sms.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const out = join(here, ".local");
const state = join(out, "state");
const wrangler = join(root, "apps/mcp-worker/node_modules/.bin/wrangler");
const PREFIX = "opensplit-";
const port = process.env.PORT ?? "8787";

if (process.argv.includes("--reset")) rmSync(out, { recursive: true, force: true });
mkdirSync(state, { recursive: true });

const WORKERS = ["api-edge", "identity-worker", "membership-worker", "policy-worker", "projects-worker", "billing-worker", "events-worker", "notifications-worker"];
const have = new Set(WORKERS.map((w) => PREFIX + w));

/** JSONC to JSON: drops comments (not the // inside strings) and trailing commas. */
const parse = (s) =>
  JSON.parse(
    s
      .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, str) => str ?? "")
      .replace(/("(?:\\.|[^"\\])*")|,(\s*[}\]])/g, (_, str, end) => str ?? end),
  );

const configs = WORKERS.map((w) => {
  const dir = join(root, "apps", w);
  const template = join(dir, "wrangler.template.jsonc");
  const cfg = parse(readFileSync(existsSync(template) ? template : join(dir, "wrangler.jsonc"), "utf8"));
  const stage = cfg.env?.stage ?? {};
  delete cfg.env;
  delete cfg.placement;
  delete cfg.workers_dev;
  cfg.main = join(dir, cfg.main);
  if (stage.d1_databases) cfg.d1_databases = [{ binding: "PLATFORM_DB", database_name: "native-local", database_id: "native-local" }];
  if (stage.kv_namespaces) cfg.kv_namespaces = [{ binding: "IDEMPOTENCY_KV", id: "native-local" }];
  if (stage.r2_buckets) cfg.r2_buckets = [{ binding: "RECEIPTS", bucket_name: "native-local" }];
  if (w === "identity-worker") {
    // Trust the local stand-in's key instead of Google's. The Worker itself is unchanged.
    const entry = join(out, "identity-entry.ts");
    writeFileSync(entry, `import worker from ${JSON.stringify(cfg.main)};
const real = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  String(input).includes("/jwk/securetoken@system.gserviceaccount.com") ? Promise.resolve(Response.json(${JSON.stringify({ keys: [jwk] })})) : real.call(globalThis, input, init)) as typeof fetch;
export default worker;
`);
    cfg.main = entry;
    cfg.vars = { ...cfg.vars, FIREBASE_PROJECT_ID: PROJECT, FIREBASE_WEB_API_KEY: "local", FIREBASE_WEB_APP_ID: "1:1:android:1" };
  }
  const services = (stage.services ?? [])
    .map((s) => ({ binding: s.binding, service: s.service.replace(/-stage$/, "") }))
    .filter((s) => have.has(s.service));
  if (services.length) cfg.services = services;
  const file = join(out, `${w}.json`);
  writeFileSync(file, JSON.stringify(cfg, null, 2));
  return file;
});

const marker = join(out, "migrated.json");
const done = new Set(existsSync(marker) ? JSON.parse(readFileSync(marker, "utf8")) : []);
const migrations = join(root, "packages/db/src/migrations");
for (const id of readdirSync(migrations).sort()) {
  if (done.has(id)) continue;
  const r = spawnSync(wrangler, ["d1", "execute", "native-local", "--local", "--yes", "-c", configs[0], "--persist-to", state, "--file", join(migrations, id, "up.sql")], { encoding: "utf8", cwd: out });
  if (r.status !== 0) {
    console.error(`migration ${id} failed\n${r.stdout}\n${r.stderr}`);
    process.exit(1);
  }
  done.add(id);
  writeFileSync(marker, JSON.stringify([...done]));
}
console.log(`local database ready (${done.size} migrations)`);

const sms = serveSms(Number(port) + 1);
sms.on("error", (e) => console.error(`texted codes are off: ${e.message}`));

const child = spawn(wrangler, ["dev", ...configs.flatMap((c) => ["-c", c]), "--persist-to", state, "--port", port, "--ip", "127.0.0.1", "--show-interactive-dev-session=false"], { stdio: "inherit", cwd: out });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => child.kill(s));
child.on("exit", (c) => process.exit(c ?? 0));

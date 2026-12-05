// Delegated tokens at the edge, scope by scope (ported from Cookpool MC-2):
// what each scope allows alone, the splits routes no scope allows, the auth
// routes, the delegation headers projects-worker gets, the resolveActor layer
// for any facade, failing closed, and a revoked token refused once the 30 s
// actor cache lets it go.

import { resolveActor } from "@api-edge/resolve-actor";
import { ACTOR_CACHE_TTL_SECONDS } from "@api-edge/actor-cache";
import { DELEGATION_ALLOWLIST, isDelegationAllowed } from "@api-edge/delegation-scopes";
import {
  ALL_SCOPES,
  DLG,
  ORG,
  SESSION_TOKEN,
  USER,
  delegatedActor,
  delegatedToken,
  edge,
  reasonOf,
  sessionActor,
} from "./delegation-fixtures";

const HEX = "0123456789abcdef0123456789abcdef";
const O = `/v1/organizations/${ORG}`;
const S = `${O}/splits`;
const GRP = `grp_${HEX}`;
const EXP = `exp_${HEX}`;
const STL = `stl_${HEX}`;

async function status(e: ReturnType<typeof edge>, method: string, path: string, token = delegatedToken()) {
  const got = await reasonOf(await e.fetch(path, method, { token }));
  return got.status === 403 ? `403 ${got.reason}` : String(got.status);
}

const READS: Array<[string, string]> = [
  ["GET", "/v1/organizations"],
  ["GET", `${S}/groups`],
  ["GET", `${S}/groups/${GRP}`],
  ["GET", `${S}/groups/${GRP}/balances`],
  ["GET", `${S}/friends`],
  ["GET", `${S}/balances`],
  ["GET", `${S}/expenses?groupId=${GRP}`],
  ["GET", `${S}/expenses/${EXP}`],
  ["GET", `${S}/expenses/${EXP}/comments`],
  ["GET", `${S}/expenses/${EXP}/history`],
  ["GET", `${S}/settlements`],
  ["GET", `${S}/settlements/${STL}/comments`],
  ["GET", `${S}/activity`],
  ["GET", `${S}/recurring`],
  ["GET", `${S}/payment-handles`],
];

const WRITES: Array<[string, string]> = [
  ["POST", `${S}/expenses`],
  ["PATCH", `${S}/expenses/${EXP}`],
  ["DELETE", `${S}/expenses/${EXP}`],
  ["DELETE", `${S}/expenses/${EXP}?restore=1`],
  ["POST", `${S}/expenses/${EXP}/comments`],
  ["POST", `${S}/settlements/${STL}/comments`],
];

/** splits.apps (HB-4): partner apps manage groups and members and scan bills. */
const APPS: Array<[string, string]> = [
  ["POST", `${S}/groups`],
  ["PATCH", `${S}/groups/${GRP}`],
  ["POST", `${S}/groups/${GRP}/members`],
  ["DELETE", `${S}/groups/${GRP}/members/gmb_${HEX}`],
  ["POST", `${S}/scan`],
  ["POST", `${S}/bills`],
  ["POST", `${S}/settlements`],
];

/** Payment changes no scope allows: deleting or restoring one. */
const SETTLEMENTS: Array<[string, string]> = [
  ["DELETE", `${S}/settlements/${STL}`],
  ["DELETE", `${S}/settlements/${STL}?restore=1`],
];

/** Every other splits route: no scope allows any of them. */
const NEVER_SPLITS: Array<[string, string]> = [
  ["DELETE", `${S}/settlements/${STL}`],
  ["DELETE", `${S}/settlements/${STL}?restore=1`],
  ["PUT", `${S}/payment-handles/upi`],
  ["DELETE", `${S}/payment-handles/upi`],
  ["DELETE", `${S}/groups/${GRP}`],
  ["POST", `${S}/groups/${GRP}/invite-code`],
  ["POST", `${S}/groups/${GRP}/members/gmb_${HEX}/invite`],
  ["GET", `${S}/bills`],
  ["POST", `${S}/groups/${GRP}/claim`],
  ["POST", `${S}/friends`],
  ["DELETE", `${S}/friends/frn_${HEX}`],
  ["GET", `${S}/invites/inv_${HEX}`],
  ["POST", `${S}/invites/inv_${HEX}/join`],
  ["POST", `${S}/recurring`],
  ["PATCH", `${S}/recurring/rec_${HEX}`],
  ["POST", `${S}/import/splitwise`],
  ["GET", `${S}/export`],
  // Not whole-path matches of an allowed route.
  ["GET", `${S}/expenses/${EXP}/comments/extra`],
  ["GET", `${S}/groups/${GRP}/balances/x`],
  ["PUT", `${S}/expenses/${EXP}`],
];

describe("each scope alone", () => {
  it("splits.read: every read, and no write", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(["splits.read"]) });
    for (const [method, path] of READS) expect([method, path, await status(e, method, path)]).toEqual([method, path, "200"]);
    for (const [method, path] of WRITES) expect([method, path, await status(e, method, path)]).toEqual([method, path, "403 scope"]);
  });

  it("splits.write: every expense and comment write, and no read", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(["splits.write"]) });
    for (const [method, path] of WRITES) expect([method, path, await status(e, method, path)]).toEqual([method, path, "200"]);
    for (const [method, path] of READS) expect([method, path, await status(e, method, path)]).toEqual([method, path, "403 scope"]);
  });

  it("splits.write: 403 scope on every group and member change, scan and bill save", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(["splits.read", "splits.write"]) });
    for (const [method, path] of APPS) expect([method, path, await status(e, method, path)]).toEqual([method, path, "403 scope"]);
  });

  it("splits.apps: creates and edits groups, adds and removes members, scans and saves a bill", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(["splits.apps"]) });
    for (const [method, path] of APPS) expect([method, path, await status(e, method, path)]).toEqual([method, path, "200"]);
    for (const [method, path] of [...READS, ...WRITES]) expect([method, path, await status(e, method, path)]).toEqual([method, path, "403 scope"]);
    expect(new Set(e.forwarded.map((f) => f.binding))).toEqual(new Set(["PROJECTS_WORKER"]));
    // The person is the subject: scans and bills count against their limits.
    expect(e.forwarded.every((f) => f.headers.get("x-actor-subject-id") === USER)).toBe(true);
  });

  it("recording a payment needs splits.apps; splits.read + splits.write alone are refused", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(["splits.read", "splits.write"]) });
    expect(await status(e, "POST", `${S}/settlements`)).toBe("403 scope");
    expect(e.forwarded).toEqual([]);
  });

  it("deleting or restoring a payment is refused for splits.write and for splits.apps", async () => {
    for (const scopes of [["splits.read", "splits.write"], ["splits.apps"], ALL_SCOPES]) {
      const e = edge({ [delegatedToken()]: delegatedActor(scopes) });
      for (const [method, path] of SETTLEMENTS) expect([scopes, method, path, await status(e, method, path)]).toEqual([scopes, method, path, "403 scope"]);
      expect(e.forwarded).toEqual([]);
    }
  });

  it("reaches projects-worker on each allowed splits route", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(ALL_SCOPES) });
    for (const [method, path] of [...READS, ...WRITES, ...APPS].filter(([, p]) => p.includes("/splits"))) {
      expect(await status(e, method, path)).toBe("200");
    }
    expect(new Set(e.forwarded.map((f) => f.binding))).toEqual(new Set(["PROJECTS_WORKER"]));
  });
});

describe("what no scope allows", () => {
  it("refuses every payment, group delete, invite, import and export route in splits, before identity is asked", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(ALL_SCOPES) });
    for (const [method, path] of [...SETTLEMENTS, ...NEVER_SPLITS]) {
      expect([method, path, await status(e, method, path)]).toEqual([method, path, "403 scope"]);
    }
    expect(e.forwarded).toEqual([]);
    expect(e.resolves()).toBe(0);
  });

  const paths: Array<[string, string]> = [
    ["POST", "/v1/auth/delegations"],
    ["GET", "/v1/auth/delegations"],
    ["DELETE", `/v1/auth/delegations/dlg_${HEX}`],
    ["PATCH", `/v1/auth/delegations/dlg_${HEX}`],
    ["GET", "/v1/auth/session"],
    ["GET", "/v1/auth/resolve"],
    ["GET", "/v1/auth/profile"],
    ["PATCH", "/v1/auth/profile"],
    ["POST", "/v1/auth/logout"],
    ["GET", "/v1/auth/security-events"],
    ["POST", "/v1/auth/login/start"],
    ["GET", "/v1/auth/oauth/github/start"],
    ["POST", "/v1/organizations"],
    ["GET", O],
    ["PATCH", O],
    ["DELETE", O],
    ["GET", `${O}/members`],
    ["POST", `${O}/invitations`],
    ["GET", `${O}/api-keys`],
    ["POST", `${O}/api-keys`],
    ["GET", `${O}/projects`],
    ["GET", `${O}/billing/summary`],
    ["POST", `${O}/billing/checkout`],
    ["GET", `${O}/audit`],
    ["PUT", "/v1/notifications/preferences"],
    ["POST", "/v1/internal/delegations/refresh"],
  ];

  it("refuses a delegated token on the auth, account and admin routes with reason scope, forwarding nothing", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(ALL_SCOPES) });
    for (const [method, path] of paths) expect([method, path, await status(e, method, path)]).toEqual([method, path, "403 scope"]);
    expect(e.forwarded).toEqual([]);
    expect(e.resolves()).toBe(0);
  });

  it("still forwards a session's delegation routes to identity", async () => {
    const e = edge({ [SESSION_TOKEN]: sessionActor });
    for (const [method, path] of paths.slice(0, 4)) expect(await status(e, method, path, SESSION_TOKEN)).toBe("200");
    expect(e.forwarded.map((f) => [f.binding, new URL(f.url).pathname])).toEqual([
      ["IDENTITY_WORKER", "/v1/auth/delegations"],
      ["IDENTITY_WORKER", "/v1/auth/delegations"],
      ["IDENTITY_WORKER", `/v1/auth/delegations/dlg_${HEX}`],
      ["IDENTITY_WORKER", `/v1/auth/delegations/dlg_${HEX}`],
    ]);
    expect(e.forwarded[0]!.headers.get("authorization")).toBe(`Bearer ${SESSION_TOKEN}`);
  });

  it("is refused the same way however the Authorization header is spelled", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(ALL_SCOPES) });
    for (const authorization of [`bearer ${delegatedToken()}`, `Bearer  ${delegatedToken()}`, delegatedToken(), `Basic ${delegatedToken()}`]) {
      expect((await reasonOf(await e.fetch(`${S}/settlements/${STL}`, "DELETE", { authorization }))).reason).toBe("scope");
    }
    expect(e.forwarded).toEqual([]);
  });
});

describe("the allowlist table", () => {
  it("only GETs need splits.read, and splits.write never touches a settlement except its comments", () => {
    for (const entry of DELEGATION_ALLOWLIST) {
      if (entry.scopes.includes("splits.read")) expect(entry.methods).toEqual(["GET"]);
      if (entry.scopes.includes("splits.write")) {
        expect(entry.methods).not.toContain("GET");
        expect(entry.pattern.source.includes("settlements") ? entry.name : "ok").toMatch(/^(ok|splits\.settlement\.comments\.create)$/);
      }
    }
  });

  it("splits.apps only records a payment, and never touches a payment handle or a group delete", () => {
    for (const entry of DELEGATION_ALLOWLIST) {
      if (!entry.scopes.includes("splits.apps")) continue;
      expect(entry.pattern.source).not.toMatch(/payment-handles/);
      if (entry.pattern.source.includes("settlements")) {
        expect([entry.name, entry.methods]).toEqual(["splits.settlements.create", ["POST"]]);
        expect(entry.pattern.source.endsWith("/settlements$")).toBe(true);
      }
      if (entry.name.startsWith("splits.group.") && !entry.name.includes("member")) expect(entry.methods).not.toContain("DELETE");
    }
  });

  it("allows nothing with no scope", () => {
    for (const [method, path] of [...READS, ...WRITES, ...APPS]) expect(isDelegationAllowed(method, new URL(path, "https://x").pathname, [])).toBe(false);
  });
});

describe("the delegation headers", () => {
  it("are sent to projects-worker for a delegated actor, comma-separated scopes", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(["splits.read", "splits.write"]) });
    await e.fetch(`${S}/expenses`, "POST");
    const h = e.forwarded[0]!.headers;
    expect([h.get("x-actor-subject-id"), h.get("x-actor-delegation-id"), h.get("x-actor-scopes"), h.get("x-actor-delegation-client")]).toEqual([
      USER,
      DLG,
      "splits.read,splits.write",
      "Claude",
    ]);
  });

  it("are never sent for a session, even when the caller sends its own", async () => {
    const e = edge({ [SESSION_TOKEN]: sessionActor });
    await e.fetch(`${S}/expenses`, "POST", {
      token: SESSION_TOKEN,
      headers: { "x-actor-delegation-id": DLG, "x-actor-scopes": ALL_SCOPES.join(",") },
    });
    const h = e.forwarded[0]!.headers;
    expect([h.get("x-actor-delegation-id"), h.get("x-actor-scopes")]).toEqual([null, null]);
  });
});

describe("resolveActor holds every delegated actor to its scopes", () => {
  it("whatever the token looks like and whichever facade asks", async () => {
    // A resolution carrying a delegation, for a token without the prefix.
    const e = edge({ opaque_token: delegatedActor(ALL_SCOPES) });
    expect(await status(e, "GET", `${O}/members`, "opaque_token")).toBe("403 scope");
    expect(await status(e, "DELETE", `${S}/settlements/${STL}`, "opaque_token")).toBe("403 scope");
    expect(await status(e, "GET", `${S}/balances`, "opaque_token")).toBe("200");
    expect(e.forwarded.map((f) => f.binding)).toEqual(["PROJECTS_WORKER"]);
  });

  it("fails closed: a sps_dlg_ token identity answers without a delegation, or with a non-user actor", async () => {
    const plain = edge({ [delegatedToken()]: sessionActor });
    expect(await status(plain, "GET", `${S}/balances`)).toBe("401");
    const sp = edge({
      [delegatedToken()]: { actor: { actorType: "service_principal", actorId: "sp_1", delegation: { id: DLG, scopes: ALL_SCOPES } } },
    });
    expect(await status(sp, "GET", `${S}/balances`)).toBe("401");
    expect([...plain.forwarded, ...sp.forwarded]).toEqual([]);
  });

  it("drops scopes it does not know", async () => {
    const e = edge({ [delegatedToken()]: delegatedActor(["splits.admin", "admin", "splits.read"]) });
    expect(await status(e, "POST", `${S}/expenses`)).toBe("403 scope");
    expect(await status(e, "GET", `${S}/balances`)).toBe("200");
    expect(e.forwarded[0]!.headers.get("x-actor-scopes")).toBe("splits.read");
  });
});

describe("a revoked token", () => {
  // The Workers Cache API, in memory, honoring max-age against a test clock.
  let clock = 0;
  const store = new Map<string, { body: string; expires: number }>();
  const fakeCaches = {
    default: {
      async match(key: string) {
        const hit = store.get(key);
        return hit && hit.expires > clock ? new Response(hit.body) : undefined;
      },
      async put(key: string, res: Response) {
        const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 0);
        store.set(key, { body: await res.text(), expires: clock + maxAge * 1000 });
      },
      async delete(key: string) {
        return store.delete(key);
      },
    },
  };
  beforeAll(() => Object.defineProperty(globalThis, "caches", { value: fakeCaches, configurable: true }));
  afterAll(() => delete (globalThis as { caches?: unknown }).caches);

  it("works from the cache for at most its 30 s, then is refused", async () => {
    const e = edge({ [delegatedToken(7)]: delegatedActor(["splits.read"]) });
    expect(await status(e, "GET", `${S}/balances`, delegatedToken(7))).toBe("200");
    const resolved = e.resolves();

    // Disconnect: identity now refuses it.
    e.tokens.set(delegatedToken(7), { status: 401 });
    clock += (ACTOR_CACHE_TTL_SECONDS - 1) * 1000;
    expect(await status(e, "GET", `${S}/balances`, delegatedToken(7))).toBe("200");
    expect(e.resolves()).toBe(resolved);
    // The cached actor still carries its scopes: no more than they allowed.
    expect(await status(e, "POST", `${S}/expenses`, delegatedToken(7))).toBe("403 scope");

    clock += 2000;
    expect(await status(e, "GET", `${S}/balances`, delegatedToken(7))).toBe("401");
  });

  it("is refused by resolveActor directly once identity says so", async () => {
    const e = edge({ [delegatedToken(8)]: { status: 401 } });
    const request = new Request(`https://edge.test${S}/balances`, {
      headers: { authorization: `Bearer ${delegatedToken(8)}` },
    });
    const r = await resolveActor(request, e.env, "req_x");
    expect("error" in r && r.error.status).toBe(401);
  });
});

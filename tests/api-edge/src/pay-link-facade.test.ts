import { handlePayLinkRoute, isPayLinkRoute } from "@api-edge/pay-link-facade";

type Env = Parameters<typeof handlePayLinkRoute>[1];
const CODE = "k7Qm2xk7Qm2xk7Qm2xk7Qm2x";

function kv(): KVNamespace {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v) } as unknown as KVNamespace;
}

function setup() {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const env = {
    ENVIRONMENT: "test",
    IDEMPOTENCY_KV: kv(),
    PROJECTS_WORKER: {
      fetch: async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return Response.json({ data: {} }, { headers: { "x-robots-tag": "noindex, nofollow" } });
      },
    },
  } as unknown as Env;
  return { env, calls };
}

const req = (path: string, method = "GET", headers: Record<string, string> = {}) =>
  new Request(`https://api.example${path}`, { method, headers, ...(method === "POST" ? { body: "{}" } : {}) });

describe("a payment request's link at the edge (PQ-1)", () => {
  it("matches only the link's own paths", () => {
    expect(isPayLinkRoute(`/v1/pay/${CODE}`)).toBe(true);
    expect(isPayLinkRoute(`/v1/pay/${CODE}/paid`)).toBe(true);
    expect(isPayLinkRoute(`/v1/pay/${CODE}/confirm`)).toBe(false);
    expect(isPayLinkRoute(`/v1/pay/`)).toBe(false);
    expect(isPayLinkRoute(`/v1/pay/a%2Fb`)).toBe(false);
  });

  it("passes the code on and nothing that says who is asking", async () => {
    const { env, calls } = setup();
    const path = `/v1/pay/${CODE}`;
    const res = await handlePayLinkRoute(
      req(path, "GET", { authorization: "Bearer secret", cookie: "a=b", "x-actor-subject-id": "usr_someone" }),
      env,
      "req_1",
      path,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(calls[0]!.url).toBe(`https://projects.internal${path}`);
    expect(Object.keys(calls[0]!.init.headers as Record<string, string>).sort()).toEqual(["content-type", "x-request-id"]);
  });

  it("is limited by address, whatever token comes with it", async () => {
    const { env, calls } = setup();
    const path = `/v1/pay/${CODE}/paid`;
    let last = 200;
    for (let i = 0; i < 31; i++) {
      last = (await handlePayLinkRoute(req(path, "POST", { "CF-Connecting-IP": "203.0.113.7", authorization: `Bearer ${i}` }), env, "req_1", path)).status;
    }
    expect(last).toBe(429);
    expect(calls).toHaveLength(30);
    expect((await handlePayLinkRoute(req(path, "POST", { "CF-Connecting-IP": "203.0.113.8" }), env, "req_1", path)).status).toBe(200);
  });

  it("takes only GET and POST", async () => {
    const { env } = setup();
    expect((await handlePayLinkRoute(req(`/v1/pay/${CODE}`, "DELETE"), env, "req_1", `/v1/pay/${CODE}`)).status).toBe(405);
  });
});

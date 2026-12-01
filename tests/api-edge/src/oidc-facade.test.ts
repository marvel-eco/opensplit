// HB-2: api-edge forwards the OIDC provider's routes to identity-worker as they
// are — 302s handed to the browser, never idempotency-cached — and lets a
// partner's sps_dlg_ token reach /oauth/userinfo.

import { isOidcRoute, handleOidcRoute } from "@api-edge/oidc-facade";
import worker from "@api-edge/index";

interface Call {
  url: string;
  init: RequestInit;
}

function fetcher(response: () => Response): { fetcher: Fetcher; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetcher: {
      fetch(input: string, init?: RequestInit) {
        calls.push({ url: input, init: init ?? {} });
        return Promise.resolve(response());
      },
      connect() {
        throw new Error("unused");
      },
    } as unknown as Fetcher,
  };
}

describe("api-edge OIDC routes", () => {
  it("matches exactly the five provider routes", () => {
    for (const p of ["/.well-known/openid-configuration", "/oauth/authorize", "/oauth/token", "/oauth/userinfo", "/oauth/jwks"]) {
      expect(isOidcRoute(p)).toBe(true);
    }
    expect(isOidcRoute("/oauth/consent")).toBe(false);
    expect(isOidcRoute("/oauth/token/x")).toBe(false);
  });

  it("hands authorize's 302 to the browser, with the query intact", async () => {
    const f = fetcher(() => new Response(null, { status: 302, headers: { location: "https://app.test/oauth/consent?request=abc" } }));
    const res = await handleOidcRoute(
      new Request("https://edge.test/oauth/authorize?client_id=cookpool&state=s"),
      { IDENTITY_WORKER: f.fetcher } as never,
      "req_t",
      "/oauth/authorize",
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://app.test/oauth/consent?request=abc");
    expect(f.calls[0]!.url).toBe("https://identity.internal/oauth/authorize?client_id=cookpool&state=s");
    expect(f.calls[0]!.init.redirect).toBe("manual");
  });

  it("forwards the token request's form body and client auth", async () => {
    const f = fetcher(() => Response.json({ access_token: "sps_dlg_x" }));
    await handleOidcRoute(
      new Request("https://edge.test/oauth/token", {
        method: "POST",
        headers: { authorization: "Basic abc", "content-type": "application/x-www-form-urlencoded", cookie: "c=1" },
        body: "grant_type=authorization_code",
      }),
      { IDENTITY_WORKER: f.fetcher } as never,
      "req_t",
      "/oauth/token",
    );
    const headers = f.calls[0]!.init.headers as Headers;
    expect(headers.get("authorization")).toBe("Basic abc");
    expect(headers.get("cookie")).toBeNull();
    expect(f.calls[0]!.init.method).toBe("POST");
  });

  it("refuses the wrong method", async () => {
    const res = await handleOidcRoute(new Request("https://edge.test/oauth/token"), {} as never, "req_t", "/oauth/token");
    expect(res.status).toBe(405);
  });

  it("lets a delegated token reach /oauth/userinfo (identity-worker checks it)", async () => {
    const f = fetcher(() => Response.json({ sub: "usr_1" }));
    const res = await worker.fetch(
      new Request("https://edge.test/oauth/userinfo", { headers: { authorization: `Bearer sps_dlg_${"a".repeat(32)}.${"b".repeat(64)}` } }),
      { IDENTITY_WORKER: f.fetcher, ENVIRONMENT: "test" } as never,
    );
    expect(res.status).toBe(200);
    expect(f.calls[0]!.url).toBe("https://identity.internal/oauth/userinfo");
  });
});

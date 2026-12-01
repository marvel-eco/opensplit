import { handleRealtime } from "@api-edge/realtime";
import type { Env } from "@api-edge/env";

const ws = (headers: Record<string, string>) =>
  new Request("https://api.test/v1/realtime", { headers: { upgrade: "websocket", ...headers } });

function env(forwarded: Request[] = []): Env {
  return {
    ENVIRONMENT: "dev",
    PROJECTS_WORKER: {
      fetch: async (r: Request) => {
        forwarded.push(r);
        return new Response("forwarded", { status: 200 });
      },
    },
    IDENTITY_WORKER: {
      fetch: async (_url: string, init?: RequestInit) => {
        const auth = new Headers(init?.headers).get("authorization");
        if (auth === "Bearer good_token") {
          return Response.json({ data: { actor: { actorType: "user", actorId: "usr_me" }, user: { email: "me@example.com" } } });
        }
        return Response.json({ error: { code: "unauthenticated", message: "no" } }, { status: 401 });
      },
    },
  } as unknown as Env;
}

describe("api-edge: live channel (/v1/realtime)", () => {
  it("needs a WebSocket upgrade", async () => {
    const res = await handleRealtime(new Request("https://api.test/v1/realtime"), env(), "req_1");
    expect(res.status).toBe(426);
  });

  it("needs the spliteco subprotocol and a token", async () => {
    expect((await handleRealtime(ws({}), env(), "req_2")).status).toBe(401);
    expect((await handleRealtime(ws({ "sec-websocket-protocol": "spliteco" }), env(), "req_3")).status).toBe(401);
  });

  it("refuses a page from another site", async () => {
    const res = await handleRealtime(
      ws({ origin: "https://evil.example", "sec-websocket-protocol": "spliteco, good_token" }),
      env(),
      "req_4",
    );
    expect(res.status).toBe(403);
  });

  it("refuses a bad token and forwards a good one as the person, without the token", async () => {
    expect((await handleRealtime(ws({ "sec-websocket-protocol": "spliteco, bad_token" }), env(), "req_5")).status).toBe(401);
    const forwarded: Request[] = [];
    await handleRealtime(ws({ "sec-websocket-protocol": "spliteco, good_token", "sec-websocket-key": "k" }), env(forwarded), "req_6");
    expect(forwarded).toHaveLength(1);
    expect(forwarded[0]!.headers.get("x-actor-subject-id")).toBe("usr_me");
    expect(forwarded[0]!.headers.get("sec-websocket-protocol")).toBe("spliteco");
    expect(forwarded[0]!.headers.get("upgrade")).toBe("websocket");
  });
});

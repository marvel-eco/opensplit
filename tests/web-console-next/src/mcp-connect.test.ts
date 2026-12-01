import {
  allowFlow,
  chosenScopes,
  defaultSwitches,
  delegationRequest,
  denyFlow,
  disconnectFlow,
  flipScope,
  mcpConnectApi,
  safeRedirect,
  type ConnectRequestInfo,
} from "@web-console-next/lib/mcp-connect";
import { safeReturnPath, loginUrlReturningTo } from "@web-console-next/lib/return-path";
import { mcpServerUrl, resolveAppConfig } from "@web-console-next/lib/app-config";

const info: ConnectRequestInfo = {
  req: "r".repeat(43),
  clientId: "https://claude.ai/oauth/client.json",
  clientName: "  Claude  ",
  clientDomain: "claude.ai",
  redirectHost: "claude.ai",
  redirectIsLoopback: false,
  requestedScopes: ["splits.read", "splits.write"],
  expiresAt: "2026-11-29T10:00:00Z",
};

describe("consent switches", () => {
  it("start read-only, keep read required, and let write be switched on", () => {
    const s = defaultSwitches();
    expect(chosenScopes(s)).toEqual(["splits.read"]);
    expect(chosenScopes(flipScope(s, "splits.read"))).toEqual(["splits.read"]);
    expect(chosenScopes(flipScope(s, "splits.write"))).toEqual(["splits.read", "splits.write"]);
    expect(delegationRequest(info, s)).toEqual({ scopes: ["splits.read"], clientName: "Claude", clientId: info.clientId, requestId: info.req });
  });
});

describe("allow and deny", () => {
  it("mints, completes and goes to the redirect", async () => {
    const went: string[] = [];
    const out = await allowFlow(
      {
        createDelegation: async () => ({ ok: true, data: { delegation: { id: "dlg_1" }, token: "sps_dlg_x" } }),
        revokeDelegation: async () => undefined,
        complete: async (b) => ({ ok: true, data: { redirectTo: `https://claude.ai/cb?code=c&d=${b.delegationId}` } }),
        go: (u) => went.push(u),
      },
      info,
      defaultSwitches(),
    );
    expect(out.kind).toBe("allowed");
    expect(went).toEqual(["https://claude.ai/cb?code=c&d=dlg_1"]);
  });

  it("revokes the new delegation when the hand-off fails, and reports an expired request", async () => {
    const revoked: string[] = [];
    const out = await allowFlow(
      {
        createDelegation: async () => ({ ok: true, data: { delegation: { id: "dlg_2" }, token: "t" } }),
        revokeDelegation: async (id) => void revoked.push(id),
        complete: async () => ({ ok: false, status: 404, code: "not_found", reason: "expired", message: "gone" }),
        go: () => undefined,
      },
      info,
      defaultSwitches(),
    );
    expect(out.kind).toBe("expired");
    expect(revoked).toEqual(["dlg_2"]);
  });

  it("never follows a javascript: redirect", async () => {
    expect(safeRedirect("javascript:alert(1)")).toBeNull();
    const went: string[] = [];
    const out = await denyFlow({ deny: async () => ({ ok: true, data: { redirectTo: "javascript:x" } }), go: (u) => went.push(u) }, info.req);
    expect(out).toEqual({ kind: "denied", redirectTo: null });
    expect(went).toEqual([]);
  });
});

describe("disconnect", () => {
  it("falls back to revoking the delegation when mcp-worker can't be reached", async () => {
    const revoked: string[] = [];
    const r = await disconnectFlow(
      {
        mcpDisconnect: async () => ({ ok: false, status: 0, code: "network_error", message: "down" }),
        revokeDelegation: async (id) => (revoked.push(id), { ok: true, data: {} }),
      },
      "dlg_3",
    );
    expect(r).toEqual({ ok: true });
    expect(revoked).toEqual(["dlg_3"]);
  });
});

describe("mcpConnectApi", () => {
  it("sends the session bearer and unwraps the envelope", async () => {
    const seen: Array<[string, RequestInit]> = [];
    const api = mcpConnectApi("https://mcp.test", "sess", async (url, init) => {
      seen.push([url, init]);
      return new Response(JSON.stringify({ data: { redirectTo: "https://x.test/cb" }, meta: {} }), { status: 200 });
    });
    expect(await api.deny("abc")).toEqual({ ok: true, data: { redirectTo: "https://x.test/cb" } });
    expect(seen[0]![0]).toBe("https://mcp.test/connect/deny");
    expect((seen[0]![1].headers as Record<string, string>).authorization).toBe("Bearer sess");
  });
});

describe("return path and MCP URL", () => {
  it("only returns to same-origin paths", () => {
    expect(safeReturnPath("/connect?req=abc")).toBe("/connect?req=abc");
    expect(safeReturnPath("//evil.test")).toBeNull();
    expect(safeReturnPath("https://evil.test")).toBeNull();
    expect(loginUrlReturningTo("/connect?req=a")).toBe("/login?next=%2Fconnect%3Freq%3Da");
  });

  it("derives the MCP server URL per environment", () => {
    expect(mcpServerUrl("stage", resolveAppConfig({}))).toBe("https://mcp-stage.spliteco.app/mcp");
    expect(mcpServerUrl("prod", resolveAppConfig({}))).toBe("https://mcp.spliteco.app/mcp");
    // An environment with no custom domain falls back to workers.dev.
    expect(mcpServerUrl("dev", resolveAppConfig({}))).toBe("https://opensplit-mcp-worker-dev.cookpool.workers.dev/mcp");
    expect(mcpServerUrl("stage", resolveAppConfig({ CONSOLE_MCP_PUBLIC_ORIGINS: "stage=https://x.test/" }))).toBe("https://x.test/mcp");
  });
});

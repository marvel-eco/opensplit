// HB-3: the delegation list marks partner apps and carries their icon.
import { withPartnerInfo } from "../../../apps/identity-worker/src/handlers/delegations";
import type { Delegation } from "@saas/contracts/delegations";

const base: Delegation = {
  id: "dlg_1",
  scopes: ["splits.read"],
  grantedScopes: ["splits.read"],
  clientName: "x",
  clientId: "x",
  kind: "assistant",
  iconUrl: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2026-04-01T00:00:00.000Z",
  lastUsedAt: null,
};

const partners = JSON.stringify([
  {
    clientId: "cookpool",
    name: "Cookpool",
    iconUrl: "https://cookpool.app/icon.png",
    redirectUris: ["https://cookpool.app/cb"],
    allowedScopes: ["splits.read"],
  },
]);

describe("withPartnerInfo", () => {
  it("marks a configured partner client and carries its icon", () => {
    const [d] = withPartnerInfo({ OAUTH_PARTNER_CLIENTS: partners }, [{ ...base, clientId: "cookpool" }]);
    expect(d).toMatchObject({ kind: "partner", iconUrl: "https://cookpool.app/icon.png" });
  });

  it("leaves any other client an assistant with no icon", () => {
    const [d] = withPartnerInfo({ OAUTH_PARTNER_CLIENTS: partners }, [{ ...base, clientId: "random-mcp-id" }]);
    expect(d).toMatchObject({ kind: "assistant", iconUrl: null });
  });

  it("treats everything as an assistant when no partners are configured", () => {
    const [d] = withPartnerInfo({}, [{ ...base, clientId: "cookpool" }]);
    expect(d!.kind).toBe("assistant");
  });
});

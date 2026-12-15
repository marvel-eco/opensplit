/**
 * lib/contacts.ts (epic mobile-apps, MB-12): contacts are normalised and
 * hashed on the phone; only hashes reach the server; matches come back with
 * names; the rest stay as new people.
 */
import { contactNumbers, findContactsOnSplitEco, forgetContactsCache } from "@/lib/contacts";

const g = globalThis as unknown as Record<string, unknown>;

function app(contacts: Array<{ name: string; phones: string[] }> | "denied", reads: string[] = []) {
  const store = new Map<string, string>();
  g.window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    Capacitor: {
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        NativeDevice: {
          readContacts: async () => {
            reads.push("read");
            return contacts === "denied" ? { permission: "denied", contacts: [] } : { permission: "granted", contacts };
          },
        },
      },
    },
  };
}

const hex = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");

afterEach(() => {
  delete g.window;
  forgetContactsCache();
});

describe("contacts on SplitEco", () => {
  it("normalises each contact's numbers and drops contacts without a usable one", () => {
    expect(
      contactNumbers([
        { name: " Asha ", phones: ["098765 43210", "+91 98765 43210", "12"] },
        { name: "Nobody", phones: ["abc"] },
        { name: "", phones: ["9123456780"] },
      ]),
    ).toEqual([{ name: "Asha", numbers: ["+919876543210"] }]);
  });

  it("sends only hashes, and splits contacts into on SplitEco and the rest", async () => {
    app([
      { name: "Asha K", phones: ["98765 43210"] },
      { name: "Ravi", phones: ["+44 7700 900123"] },
      { name: "Meera", phones: ["9123456780"] },
    ]);
    const sent: string[][] = [];
    const client = {
      splits: {
        matchContacts: async (_o: string, b: { hashes: string[] }) => {
          sent.push(b.hashes);
          return {
            matches: [
              { hash: await hex("+919876543210"), userId: "usr_asha", displayName: "Asha Kumar", avatarUrl: null, avatarColor: "#123456" },
              { hash: await hex("+447700900123"), userId: "usr_ravi", displayName: null, avatarUrl: null, avatarColor: "#654321" },
            ],
          };
        },
      },
    } as never;
    const r = await findContactsOnSplitEco(client, "org_1");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    expect(JSON.stringify(sent)).not.toContain("9876543210");
    expect(r?.onSplitEco.map((p) => [p.userId, p.displayName, p.contactName])).toEqual([
      ["usr_asha", "Asha Kumar", "Asha K"],
      ["usr_ravi", "Ravi", "Ravi"],
    ]);
    expect(r?.others).toEqual([{ name: "Meera", e164: "+919123456780" }]);
    // Cached: no second trip.
    await findContactsOnSplitEco(client, "org_1");
    expect(sent).toHaveLength(1);
  });

  it("is null in a browser or when access is refused", async () => {
    const client = { splits: { matchContacts: async () => ({ matches: [] }) } } as never;
    expect(await findContactsOnSplitEco(client, "org_1")).toBeNull();
    app("denied");
    expect(await findContactsOnSplitEco(client, "org_1")).toBeNull();
  });

  it("never reads (so never asks) quietly until contacts were allowed once", async () => {
    const reads: string[] = [];
    app([{ name: "Asha", phones: ["9876543210"] }], reads);
    const client = { splits: { matchContacts: async () => ({ matches: [] }) } } as never;
    expect(await findContactsOnSplitEco(client, "org_1", false, true)).toBeNull();
    expect(reads).toEqual([]);
    expect(await findContactsOnSplitEco(client, "org_1")).not.toBeNull();
    forgetContactsCache();
    expect(await findContactsOnSplitEco(client, "org_1", false, true)).not.toBeNull();
    expect(reads).toEqual(["read", "read"]);
  });
});

/** PQ-6: who a group's "Remind everyone" is for. */
import { nameList, owersInGroup } from "@web-console-next/lib/remind-everyone";

const pay = (fromUserId: string, toUserId: string, amountCents: number, currency = "INR") => ({ fromUserId, toUserId, amountCents, currency });
const names: Record<string, string> = { usr_a: "Asha", usr_b: "Ben", frn_d: "Dev", usr_m: "Meera" };
const run = (transfers: ReturnType<typeof pay>[], overall: Record<string, { currency: string; amountCents: number }[]> = {}) =>
  owersInGroup({ transfers, me: "me", nameOf: (id) => names[id] ?? "Someone", overall: (id) => overall[id] ?? null });

describe("owersInGroup", () => {
  it("lists only people who owe you, with an account first", () => {
    const { owers, youOwe } = run([pay("frn_d", "me", 500), pay("usr_b", "me", 300), pay("me", "usr_a", 200), pay("usr_m", "usr_a", 900)]);
    expect(owers.map((o) => [o.name, o.joined, o.owes[0]!.amountCents])).toEqual([["Ben", true, 300], ["Dev", false, 500]]);
    expect(youOwe).toEqual(["Asha"]);
  });

  it("puts one person's currencies together, the largest first", () => {
    const { owers } = run([pay("usr_b", "me", 300, "EUR"), pay("usr_b", "me", 900)]);
    expect(owers).toHaveLength(1);
    expect(owers[0]!.owes).toEqual([{ currency: "INR", amountCents: 900 }, { currency: "EUR", amountCents: 300 }]);
  });

  it("asks for nothing on a card when other groups cancel it out", () => {
    const owed = [pay("frn_d", "me", 500), pay("frn_d", "me", 200, "EUR")];
    expect(run(owed).owers[0]!.ask).toEqual({ currency: "INR", amountCents: 500 });
    expect(run(owed, { frn_d: [{ currency: "INR", amountCents: -100 }, { currency: "EUR", amountCents: 200 }] }).owers[0]!.ask).toEqual({ currency: "EUR", amountCents: 200 });
    expect(run(owed, { frn_d: [] }).owers[0]!.ask).toBeNull();
  });
});

it("writes a list of names", () => {
  expect(["Asha", "Ben", "Meera", "Dev"].map((_, i, all) => nameList(all.slice(0, i + 1)))).toEqual(["Asha", "Asha and Ben", "Asha, Ben and Meera", "Asha, Ben and 2 others"]);
});

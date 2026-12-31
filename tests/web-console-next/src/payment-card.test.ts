/** PQ-3: the picture of a payment request. Laid out with a stand-in ruler; nothing is painted here. */
import type { SplitPairSum, SplitPaymentRequest } from "@saas/contracts/splits";
import { CARD_WIDTH, layoutCard, payLinkUrl, shareText, type CardInput, type Measure } from "@web-console-next/lib/payment-card";
import { requestWords } from "@web-console-next/components/splits/request-panel";

const ruler: Measure = (t, size) => [...t].length * size * 0.55;
const sum: SplitPairSum = {
  currency: "INR",
  balanceCents: 93_300,
  lentCents: 201_300,
  borrowedCents: 108_000,
  settledCents: 0,
  evenedCents: 0,
  expenseCount: 7,
  expenseTotalCents: 1_143_000,
  groups: ["Goa trip", "Flat"],
  withoutGroup: true,
};
const input = (over: Partial<CardInput> = {}): CardInput => ({
  kind: "ask",
  amountCents: 93_300,
  sum,
  from: "Nila Menon",
  to: "Dev",
  upiId: "nila@okhdfcbank",
  at: new Date(2026, 11, 24, 9, 41),
  ...over,
});
const words = (over?: Partial<CardInput>) =>
  layoutCard(input(over), ruler)
    .ops.flatMap((o) => (o.op === "text" ? [o.text.replace(/\u00a0|\u202f/g, " ")] : []));

describe("the card", () => {
  it("has the total, the expenses, the calculation, the QR code and the UPI ID, and nothing else", () => {
    expect(words()).toEqual([
      "SplitEco",
      "Dev owes Nila",
      "₹933.00",
      "7 expenses, ₹11,430.00 in all",
      "Goa trip, Flat, No group",
      "₹2,013.00",
      "Nila paid for Dev",
      "− ₹1,080.00",
      "Dev paid for Nila",
      "₹933.00",
      "Dev pays Nila",
      "Scan with any UPI app,",
      "or pay to",
      "nila@okhdfcbank",
      "Dec 24, 2026, 9:41 AM",
    ]);
    const qr = layoutCard(input(), ruler).ops.find((o) => o.op === "qr");
    expect(qr).toMatchObject({ payload: expect.stringContaining("pa=nila@okhdfcbank") });
    expect(qr).toMatchObject({ payload: expect.stringContaining("am=933.00") });
  });

  it("has no way to pay on money you sent, without a UPI ID, or in another currency", () => {
    const codes = (over: Partial<CardInput>) => layoutCard(input(over), ruler).ops.filter((o) => o.op === "qr").length;
    expect(codes({})).toBe(1);
    expect(codes({ upiId: null })).toBe(0);
    expect(codes({ sum: { ...sum, currency: "USD" } })).toBe(0);
    const sent = { kind: "sent" as const, sum: { ...sum, lentCents: 0, balanceCents: -108_000 }, amountCents: 108_000 };
    expect(codes(sent)).toBe(0);
    expect(words(sent)).toEqual(expect.arrayContaining(["Nila sent Dev", "Nila sent Dev"]));
  });

  it("keeps everything inside the picture, whatever the names and amounts", () => {
    const long = {
      from: "Venkatanarasimharajuvaripeta Rao",
      to: "Konstantinopolitanische Schmidt",
      amountCents: 123_456_789_00,
      sum: { ...sum, balanceCents: 123_456_789_00, evenedCents: 5, groups: Array.from({ length: 12 }, (_, i) => `Group number ${i}`) },
      upiId: "a.very.long.handle.that.goes.on.and.on.1234567890@okhdfcbank",
    };
    const { ops, height, width } = layoutCard(input(long), ruler);
    expect(width).toBe(CARD_WIDTH);
    for (const o of ops) {
      const w = o.op === "text" ? ruler(o.text, o.size, o.weight) : o.op === "box" ? o.w : o.size;
      const left = o.op === "text" && o.align === "right" ? o.x - w : o.x;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + w).toBeLessThanOrEqual(CARD_WIDTH);
      expect(o.y).toBeLessThan(height);
    }
    // The amount and the UPI ID are never cut.
    const said = ops.flatMap((o) => (o.op === "text" ? [o.text] : []));
    expect(said.some((t) => t.includes("123,456,789.00"))).toBe(true);
    expect(said.join("")).toContain(long.upiId);
  });
});

it("says what goes with the picture", () => {
  const url = payLinkUrl("https://spliteco.app", "abc");
  expect(`${shareText({ kind: "ask", amountCents: 93_300, currency: "INR", to: "Dev Nair" })} ${url}`).toBe(
    "Hi Dev, this is ₹933.00 between us. The details are here: https://spliteco.app/pay/abc",
  );
  expect(shareText({ kind: "sent", amountCents: 500, currency: "INR", to: "Dev" })).toBe("Hi Dev, I’ve sent you ₹5.00. Can you confirm it here?");
});

it("says where an open request stands", () => {
  const r = (over: Partial<SplitPaymentRequest>): SplitPaymentRequest => ({
    id: "prq_1",
    code: "c",
    personUserId: "frn_dev",
    kind: "ask",
    currency: "INR",
    amountCents: 93_300,
    state: "sent",
    saidCents: null,
    createdAt: "",
    sharedAt: "",
    openedAt: null,
    saidAt: null,
    notYetAt: null,
    closedAt: null,
    expiresAt: "",
    ...over,
  });
  expect(requestWords(r({}), "Dev Nair")).toEqual({ title: "Request for ₹933.00 shared", text: "Not opened yet." });
  expect(requestWords(r({ state: "opened", openedAt: "x" }), "Dev").text).toBe("Dev has opened it.");
  expect(requestWords(r({ state: "said_paid", saidCents: 50_000 }), "Dev").title).toBe("Dev says they’ve paid ₹500.00");
  expect(requestWords(r({ state: "opened", openedAt: "x", notYetAt: "y" }), "Dev").text).toMatch(/You said/);
  expect(requestWords(r({ kind: "sent" }), "Dev")).toEqual({ title: "Told Dev you sent ₹933.00", text: "Not opened yet. It clears when they confirm." });
  expect(requestWords(r({ kind: "sent", openedAt: "x", notYetAt: "y" }), "Dev").text).toMatch(/hasn’t arrived yet/);
});

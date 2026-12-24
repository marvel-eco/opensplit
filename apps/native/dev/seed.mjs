#!/usr/bin/env node
// Fills the local API with a believable account: asha@example.test, four
// groups, friends, three months of expenses, payments and comments.
// Refuses anything but this machine.
const base = process.env.API ?? "http://127.0.0.1:8787";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(base)) throw new Error("seed.mjs only writes to the local API");

async function call(token, method, path, body) {
  const r = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${JSON.stringify(j)}`);
  return j.data;
}
async function person(email, displayName) {
  const s = await call(null, "POST", "/v1/auth/login/start", { email });
  const { token, user } = await call(null, "POST", "/v1/auth/login/complete", { challengeId: s.challengeId, code: s.delivery.code });
  await call(token, "PATCH", "/v1/auth/profile", { displayName });
  let { organizations } = await call(token, "GET", "/v1/organizations");
  if (!organizations.length) {
    await call(token, "POST", "/v1/organizations", { name: displayName, slug: `personal-${user.id.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`.slice(0, 63) });
    ({ organizations } = await call(token, "GET", "/v1/organizations"));
  }
  const s0 = `/v1/organizations/${organizations[0].id}/splits`;
  return { token, id: user.id, name: displayName, email, get: (p) => call(token, "GET", s0 + p), post: (p, b) => call(token, "POST", s0 + p, b), put: (p, b) => call(token, "PUT", s0 + p, b) };
}
const day = (ago) => new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);

const asha = await person("asha@example.test", "Asha Rao");
if ((await asha.get("/groups")).groups.some((g) => g.name === "Goa, December")) {
  console.log("already seeded");
  process.exit(0);
}
const ben = await person("ben@example.test", "Ben Shaw");
const mira = await person("mira@example.test", "Mira Kapoor");
await asha.put(`/payment-handles/${asha.id}`, { upiId: "asha@okhdfcbank" });
await ben.put(`/payment-handles/${ben.id}`, { upiId: "ben@okaxis" });

async function group(name, type, others, guests = []) {
  const { group: g } = await asha.post("/groups", { name, type, defaultCurrency: "INR", simplifyDebts: true, members: guests.map((displayName) => ({ displayName })) });
  for (const p of others) await p.post(`/invites/${g.inviteCode}/join`, {});
  return (await asha.get(`/groups/${g.id}`)).group;
}
async function spend(g, by, description, rupees, category, ago, extra = {}) {
  const who = extra.who ?? g.members.map((m) => m.userId);
  const { who: _w, comment, ...rest } = extra;
  const { expense } = await asha.post("/expenses", {
    groupId: g.id, description, category, currency: "INR", amountCents: Math.round(rupees * 100), splitMethod: "equal",
    paidByUserId: by, participants: who.map((userId) => ({ userId })), expenseDate: day(ago), ...rest,
  });
  for (const [p, body] of comment ?? []) await p.post(`/expenses/${expense.id}/comments`, { body, authorName: p.name });
  return expense;
}

const goa = await group("Goa, December", "trip", [ben, mira], ["Dev Nair"]);
const flat = await group("Indiranagar flat", "home", [mira]);
const us = await group("Ben & me", "couple", [ben]);
const quiz = await group("Quiz night", "other", [ben, mira], ["Zoya Khan", "Ishaan Bose"]);
const dev = goa.members.find((m) => m.displayName === "Dev Nair").userId;

await spend(flat, asha.id, "Rent, October", 42000, "lodging", 82);
await spend(flat, mira.id, "Rent, November", 42000, "lodging", 52);
await spend(flat, asha.id, "Broadband", 1179, "utilities", 47);
await spend(flat, mira.id, "Electricity", 2360.5, "utilities", 40);
await spend(flat, asha.id, "Rent, December", 42000, "lodging", 22);
await spend(flat, mira.id, "Big Basket order", 3184, "groceries", 9);
await spend(quiz, ben.id, "Pub quiz and pizza", 3650, "entertainment", 34);
await spend(quiz, asha.id, "Entry fees", 1500, "entertainment", 13);
await spend(us, asha.id, "Dinner at Naru", 5240, "food", 27);
await spend(us, ben.id, "Film tickets", 760, "entertainment", 16);
await spend(us, ben.id, "Airport cab", 1140, "transport", 6);
await spend(goa, asha.id, "Villa, three nights", 28800, "lodging", 5, { comment: [[ben, "That pool was worth it"], [mira, "Sending my share tonight"]] });
await spend(goa, ben.id, "Scooter hire", 3600, "transport", 4);
await spend(goa, mira.id, "Seafood at Fisherman's", 6420, "food", 3, { comment: [[asha, "Best prawns of the trip"]] });
await spend(goa, dev, "Fuel", 1210, "transport", 3);
await spend(goa, asha.id, "Dudhsagar day trip", 8400, "entertainment", 2, {
  splitMethod: "shares", participants: goa.members.map((m) => ({ userId: m.userId, shares: m.userId === ben.id ? 2 : 1 })),
});
await spend(goa, ben.id, "Beach shack lunch", 2875, "food", 1);
await spend(goa, mira.id, "Cashews and feni", 1960, "groceries", 0);
await mira.post("/settlements", { groupId: flat.id, fromUserId: mira.id, toUserId: asha.id, currency: "INR", amountCents: 1500000, paymentMethod: "upi", settledAt: day(20) });
await ben.post("/settlements", { groupId: quiz.id, fromUserId: asha.id, toUserId: ben.id, currency: "INR", amountCents: 43000, paymentMethod: "cash", settledAt: day(11) });
await asha.post("/friends", { displayName: "Kabir Sethi" });
console.log("seeded: sign in as asha@example.test (also ben@, mira@)");

# opensplit-core — risks and open questions

Each entry is a letter, a title, and a state: **RISK** (open, with a mitigation), **RESOLVED** (decided; say what and why), **ACCEPTED** (a cost we carry knowingly), **SETTLED** (decided for now; revisit on a stated cadence).

## OS-A — D1 lacks interactive multi-statement transactions (RISK, mitigated)

Cloudflare D1 executes statements via `db.batch([...])` rather than interactive `BEGIN ... COMMIT` transactions. Writing an expense row plus its payers and shares could leave partial rows if sent as separate queries.

**Mitigation:** Every multi-table write (expense + payers + shares, or group + initial admin member) executes inside a single atomic `D1Database.batch([...])` call with client-generated ULID/prefixed IDs, and idempotency keys are enforced at `api-edge` via KV.

## OS-B — Rounding drift in multi-way splits (RESOLVED)

Splitting `$10.00` equally across 3 people produces `$3.333...`. Floating-point storage causes balances to drift by `$0.01` over time.

**Decision:** All amounts are stored as integer minor units (`amount_cents`). Remainder cents (`amount % N`) are deterministically allocated `+1` cent to the first `R` participants sorted by `user_id`, and the server rejects any payload where `sum(paid_cents) !== amount_cents` or `sum(owed_cents) !== amount_cents`.

## OS-C — Native mobile feel vs. App Store binary (RESOLVED)

Building separate React Native / Flutter apps would double maintenance and require Apple/Google developer accounts before shipping v1.

**Decision:** Ship an installable mobile-first PWA in `apps/web-console-next` with `framer-motion` spring transitions, swipe gestures, bottom sheets, safe-area insets, and bottom tab navigation. The same web bundle can be wrapped in Capacitor in a future epic if native store distribution is desired.

## OS-D — Cloudflare Workers bundle size with animation libraries (RISK, mitigated)

Next.js on Cloudflare Workers (`@opennextjs/cloudflare`) has a strict Worker script size ceiling. Heavy client libraries imported into server components could bloat the server bundle.

**Mitigation:** Keep `framer-motion` strictly inside `'use client'` modules using `LazyMotion` + `domAnimation`, and verify bundle size with `pnpm build` / `orun plan` on every PR.

## OS-E — Multi-currency totals without live FX rates (ACCEPTED)

Groups traveling internationally may log expenses in both `INR` and `USD`. Without a paid FX API, we cannot collapse them into a single converted number accurately.

**Accepted trade:** Balances and simplified debts are computed and displayed cleanly per currency (matching Splitwise's default multi-currency behavior).

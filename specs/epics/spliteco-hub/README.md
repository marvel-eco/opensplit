# SplitEco as the hub

**SplitEco is the main app; Cookpool and later sister apps plug into it.
People sign in to a partner app with their SplitEco account. The partner reads
and manages their real SplitEco groups through a scoped API, posts expenses
tagged with its own name, and hears about changes through webhooks. SplitEco
stays app-neutral: there is no "Cookpool group" and no locked expense. A group
is a group, and an expense a partner posted is edited like any other.**

## Status

| | |
|---|---|
| State | Backlog: spec under review |
| Key | `HB` |
| First partner | Cookpool (its own epic follows this one) |
| Estimate | About 2–3 weeks, one task and one PR per milestone (HB1 has two) |

## Read in this order
1. [design.md](design.md): the model, the decisions and the rejected alternatives
2. [implementation-plan.md](implementation-plan.md): done-when per milestone
3. [risks-and-open-questions.md](risks-and-open-questions.md)
4. [IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md)

## Milestones

| # | Milestone | What is true when it lands | Task |
|---|---|---|---|
| HB0 | Spec | This doc set is on main | HB-1 |
| HB1 | Sign in with SplitEco | OIDC authorization code + PKCE, a client registry, a consent screen, Connected apps | HB-2, HB-3 |
| HB2 | Groups API for apps | A new `splits.groups` scope lets an app create and rename groups and add and remove members | HB-4 |
| HB3 | Tagged expenses | `source` and `sourceRef` on expenses; `?source=` filter; no change to how SplitEco shows them | HB-5 |
| HB4 | Change events | Signed webhooks to the client for groups it has touched | HB-6 |
| HB5 | Partner guide | docs/partner-apps.md, Cookpool's stage client registered, smoke script green | HB-7 |

## Decided (owner, 2026-12-02)
- SplitEco is the main app and the only sign-in; Cookpool is a sub-app.
- SplitEco owns groups, members, expenses, balances and settling up. Cookpool keeps only dish and item prices and links its kitchen to a SplitEco group id.
- Groups carry no Cookpool marker. In Cookpool you import a SplitEco group or create a new one, and the new one is a plain SplitEco group.
- Changes made in Cookpool write through to SplitEco. Expenses carry a source tag so Cookpool can list only its own.
- Partner-posted expenses are freely editable in SplitEco.
- No data migration: Cookpool is unreleased.

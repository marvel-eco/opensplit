# SplitEco as the hub

**SplitEco is the main app; Cookpool and later sister apps plug into it.
People sign in to a partner app with their SplitEco account. The partner
manages their real SplitEco groups through a scoped API, scans bills with
SplitEco's AI, and posts each cost as a finalized itemized expense once it is
settled in the partner app. Every notification and reminder comes from SplitEco;
the partner sends none. SplitEco stays app-neutral: no "Cookpool group", no
locked expense.**

## Status

| | |
|---|---|
| State | Backlog: spec under review |
| Key | `HB` |
| First partner | Cookpool (its own epic follows this one) |
| Estimate | About 2 weeks, one task and one PR per milestone (HB1 has two) |

## Read in this order
1. [design.md](design.md): the model, the decisions and the rejected alternatives
2. [implementation-plan.md](implementation-plan.md): done-when per milestone
3. [risks-and-open-questions.md](risks-and-open-questions.md)
4. [IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md)

## Milestones

| # | Milestone | What is true when it lands | Task |
|---|---|---|---|
| HB0 | Spec | This doc set is on main | HB-1 |
| HB1 | Sign in with SplitEco | OIDC code + PKCE, clients in config, a consent screen, Connected apps | HB-2, HB-3 |
| HB2 | Groups and AI for apps | A `splits.apps` scope: group and member management plus bill scanning | HB-4 |
| HB3 | Finalized splits from apps | Apps post finalized itemized expenses tagged with their name; `?source=` filter; no open splits | HB-5 |
| HB4 | Partner guide | docs/partner-apps.md, Cookpool's stage client registered, smoke script green | HB-6 |

## Decided (owner, 2026-12-02)
- SplitEco is the main app and the only sign-in; Cookpool is a sub-app.
- SplitEco owns groups, members, expenses, balances, settling up and notifications. Cookpool keeps dish and item prices and links a kitchen to a SplitEco group id.
- Groups carry no Cookpool marker. Cookpool imports a SplitEco group or creates a plain new one.
- Cookpool tracks who used what itself and posts only finalized splits to SplitEco, where they are freely editable.
- Cookpool uses SplitEco's AI through the API; it has no AI key of its own.
- Nobody uses SplitEco yet, so there is no backfill or compatibility work; stage and prod data can be wiped.

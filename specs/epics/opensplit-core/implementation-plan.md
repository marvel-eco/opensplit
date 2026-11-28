# opensplit-core — implementation plan

Milestones land in order. Each is one task and one pull request, landed with `orun pr land` (or `gh pr merge --squash` when all checks are green). A milestone is marked ✅ here when its "done when" list is true, and recorded in `IMPLEMENTATION-STATUS.md`.

## OS0 — the spec ✅

This doc set (`specs/epics/opensplit-core/`) and `tasks/OS-1.TaskContract.yaml`, merged to `main` and attached to the epic.

**Done when**
- all five epic documents and `tasks/OS-1.TaskContract.yaml` are on `main`
- `task_get opensplit-core` shows the epic and milestones OS0–OS3 and `OS-1` reads `done`

## OS1 — Expense ledger, splits & debt simplification API ✅

Adds the numbered D1 migration in `packages/db` (groups, members, expenses, payers, shares, settlements, comments, recurring rules), shared wire types and validation schemas in `packages/contracts`, SDK methods in `packages/sdk`, integer-cent split calculation + greedy min-cash-flow debt simplification + full CRUD/balance/settle/comment routes in `apps/projects-worker`, and edge routing in `apps/api-edge`.

**Done when**
- D1 migration applies cleanly on both `stage` and `prod`
- unit tests verify exact cent conservation across all 5 split modes (equal, exact, percentage, shares, itemized) and greedy debt simplification
- live `stage` and `prod` API routes create a group, log expenses, return simplified balances, record a settlement, and return zero net balance

## OS2 — Native-feeling mobile & web Splitwise UI ✅

Replaces the workspace console in `apps/web-console-next` with the OpenSplit mobile-first + desktop PWA: installable manifest, safe-area mobile bottom-tab navigation (Groups, Friends, `+` FAB, Activity, Account) and desktop 3-column layout, Splitwise-faithful color tokens and tabular numerals, `framer-motion` spring page/sheet transitions, swipe-to-delete/settle gestures, bottom-sheet Add Expense modal with all 5 split modes, one-tap Settle Up with confirmation animation, and Activity feed with expense comments.

**Done when**
- PWA manifest and mobile viewport metadata validate and install cleanly on iOS/Android/desktop
- user can create a group, add expenses with each split mode, view updated simplified balances, settle up, and post a comment in the live `stage` and `prod` console
- responsive mobile bottom-tab shell, bottom-sheet modals, and spring animations render without layout shift or console errors across mobile (`390px`) and desktop (`1280px`) viewports

## OS3 — Invites, recurring expenses, reminders & export

Adds shareable group invite links (`/invite/{code}` onboarding flow), scheduled recurring expense creation via Cloudflare Workers cron trigger, settle-up reminders dispatched through `notifications-worker`, and one-click CSV/JSON ledger export from any group or account screen.

**Done when**
- a second authenticated user joins an existing group via its invite URL and immediately sees group expenses and balances
- creating a recurring expense rule and triggering the scheduled job materializes the expense and advances `next_run_date`
- sending a settle-up reminder creates an activity/notification entry for the debtor
- CSV and JSON export endpoints download valid, balanced ledger files matching the group's expenses and settlements

## Sequencing note

- **OS1 precedes OS2** because the PWA consumes the typed ledger, balance, and settlement contracts directly from `packages/sdk` and `apps/api-edge`.
- **OS2 precedes OS3** so invite links, recurring expense controls, reminder buttons, and export actions plug directly into the finished mobile and desktop screens.
- Every milestone leaves `stage` and `prod` deployable and user-testable with zero external third-party secrets required.

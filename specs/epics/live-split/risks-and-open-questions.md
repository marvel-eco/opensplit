# Open Split — Risks & Open Questions

## Risks & mitigations

1. **Concurrent edits clobbering `draft_state_json`:**
   - *Risk:* Two group members open the same Open split and edit different items at the same time; last-write-wins overwrites the first member's claim.
   - *Mitigation:* Include `expectedUpdatedAt` (optimistic concurrency check) on `PATCH /expenses/:id` for open splits in `LS1`/`LS3`, returning `409 Conflict` with the latest expense so the UI can refresh and re-apply cleanly.

2. **Open split accidentally counted in balances or CSV exports:**
   - *Risk:* A balance query misses `AND status = 'finalized'`, inflating `"You owe overall"`.
   - *Mitigation:* Audit every `FROM split_expenses` query in `apps/projects-worker/src/splits/router.ts` and add a dedicated regression test in `LS1` asserting that creating an `open` expense changes group, friend, and simplified balances by `0`, and finalizing it updates them by the exact share.

3. **Oversized `draft_state_json` payload:**
   - *Risk:* Malformed or huge client JSON bloats D1 rows.
   - *Mitigation:* Validate `draftState` with Zod in `packages/contracts` and enforce a 64 KB byte cap on `draft_state_json` in `projects-worker`; clear `draft_state_json = NULL` on finalization.

4. **Unfinished splits lingering forever:**
   - *Risk:* Groups forget to finalize an Open split.
   - *Mitigation:* Keep the `● Open split (N)` counter visible on the group header and provide a one-tap **Nudge** action in `LS3`.

## Open questions (with defaults)

- **Q1: Who may finalize an Open split?**
  - *Default:* Any group member (matching SplitEco's existing open-edit model for group expenses), recording `finalized_by = actorUserId` in history.
- **Q2: Should a finalized expense be re-openable?**
  - *Default:* Yes — tapping `Save` (draft icon) when editing a finalized expense moves it back to `status = 'open'` and removes it from balances until finalized again.

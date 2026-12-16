# opensplit-core (OS) — Implementation status

As-built ≠ intent. This file records what actually shipped, and every place
the code departed from `design.md`.

| Milestone | State | PR |
|---|---|---|
| OS0 — the spec | ✅ Done | #2 |
| OS1 — Expense ledger, splits & debt simplification API | ✅ Done | #3 |
| OS2 — Native-feeling mobile & web Splitwise UI | ✅ Done | (this PR) |
| OS3 — Invites, recurring expenses, reminders & export | | |

## Outside the milestones

| Task | What | State | PR |
|---|---|---|---|
| OS-5 | A shared `preview` environment that pull requests labelled `preview` deploy into (ai/context/operations.md, "The PR preview") | In review | (this PR) |

## Departures from the design

- OS-5 adds a fourth environment, `preview`, that `design.md` does not
  describe: one shared copy of the product for trying a pull request before
  it merges. It is deployed only by `.github/workflows/preview.yml` and never
  by a merge.

# Risks and open questions

## Risks
- **A wrong repeat creates real debts.** *Mitigation:* the unique index (one
  expense per rule per date), the same save path as a person's own expense,
  and no backfill. A repeated expense can be edited or deleted like any other.
- **Rules already in the database** may be long overdue. The no-backfill rule
  means each creates one expense on the first run after deploy. Nobody uses
  SplitEco yet, so this is small; check the `recurring.run` log line after the
  first run.
- **D1 has no transactions across statements.** Each step orders its writes so
  a crash between them repeats work harmlessly (a skipped insert, a notice not
  marked) rather than losing or doubling money.
- **Nudges can annoy.** *Mitigation:* one a week at most, only after 14 quiet
  days, and off with the existing Reminders switch.
- **Cost of the nudge step.** It needs each person's overall balance. It reads
  people in batches and stops at 500 a run.
- **The job has never run in production** before RS-5 merged. Watch the first
  runs' log lines.

## Open questions (default in bold)
1. Nudge threshold: **14 days without a payment, then weekly.**
2. Summary day: **the 1st, UTC.** It can arrive on the evening of the last day
   or the morning of the 1st, depending on the person's time zone.
3. Should the people who are owed get a weekly digest too? **Not in this epic.**

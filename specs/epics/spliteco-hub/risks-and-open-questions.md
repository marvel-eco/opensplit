# Risks and open questions

## Risks

**R1 Token theft from a partner server.** A stolen app token can act on every
group of that person. *Mitigation:* scoped (no settlements, no account
routes), short-lived with rotating refresh, revocable in Connected apps, and
logged to security events.

**R2 Cookpool overwrites a split someone changed in SplitEco.** *Mitigation:*
the partner guide says to re-read before each update and to stop writing a
split once it is finalized or edited in SplitEco (Cookpool shows "changed in
SplitEco").

**R3 AI cost from a partner.** *Mitigation:* scans through the app token count
against the person's existing scan limits and metering.

**R4 Deploy-token budget.** HB1 touches identity-worker, api-edge and the web
console; with about 25 jobs per full deploy against the 200-a-day broker
limit, land a few rungs per day at most.

## Open questions (default in bold)

- **Q1** Token lifetimes? **Access 1 hour, refresh 90 days.**
- **Q2** Consent screen for first-party apps? **Yes, once per app.**
- **Q3** What do people see in SplitEco while a cook is in progress? **Nothing;
  it appears once Cookpool finalizes it, and in-progress reminders are Cookpool's.**
- **Q4** Can a partner delete a group? **No: archive and delete stay in SplitEco.**

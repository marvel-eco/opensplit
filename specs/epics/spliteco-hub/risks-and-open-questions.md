# Risks and open questions

## Risks

**R1 Token theft from a partner server.** A stolen app token can act on every
group of that person. *Mitigation:* tokens are scoped (no settlements, no
account routes), short-lived with rotating refresh, revocable in Connected
apps, and every use goes to the security-events log.

**R2 A partner edits an expense the person already changed in SplitEco.**
*Mitigation:* `expense.updated` tells the partner; the partner guide says to
stop overwriting an expense once SplitEco has changed it (Cookpool shows
"changed in SplitEco").

**R3 Email reuse across providers.** *Mitigation:* `sub` is the SplitEco user
id, never the email; partners key accounts on `sub`.

**R4 Deploy-token budget.** HB1 touches identity-worker, api-edge and the web
console; with about 25 jobs per full deploy against the 200-a-day broker limit,
land at most a few rungs per day.

## Open questions (default in bold)

- **Q1** Token lifetimes? **Access 1 hour, refresh 90 days (the existing
  delegation length).**
- **Q2** Skip the consent screen for first-party apps? **No: show it once per
  app, so people know Cookpool can change their groups.**
- **Q3** Can a partner delete a group? **No: archive and delete stay in
  SplitEco.**
- **Q4** Webhook events for expenses other apps or people add? **No: only the
  partner's own `source`, plus group and member events.**

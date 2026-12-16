# Implementation plan

| Milestone | Task | What lands |
|---|---|---|
| PS0 | PS-1 | This doc set, the epic and the task contracts |
| PS1 | PS-2 | Identity: `phone/methods` and `phone/sms` (sign in or sign up with a Firebase token), phone accounts with a placeholder email, email codes for existing accounts only |
| PS1 | PS-3 | Identity: WhatsApp codes for sign-in (`phone/start`, `phone/complete`), `identity_phone_challenges`, Evolution settings for the identity worker |
| PS1 | PS-4 | Console: phone-first sign-in and sign-up, name step, Google, email sign-in for existing accounts |
| PS2 | PS-5 | Console: the phone gate after sign-in |
| PS3 | PS-6 | Identity + console: add a verified email in Account; profile reports `hasEmail` |
| PS3 | PS-7 | Identity + console: link Google in Account |

Each task is one pull request, merged when green; the merge deploys stage, then prod.

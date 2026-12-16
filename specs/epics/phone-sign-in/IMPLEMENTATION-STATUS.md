# Implementation status

| # | Milestone | State | PR |
|---|---|---|---|
| PS0 | The spec | Done | PS-1 |
| PS1 | Sign up and sign in with your phone | Server, SMS (PS-2) | |
| PS2 | Every account has a verified phone | Not started | |
| PS3 | Email and Google are optional extras | Not started | |

## Departures from the design

- PS-2: the profile and session report `email: null` and `hasEmail: false` for a phone account, as designed. The actor identity hands to other workers (`/v1/auth/resolve`) carries an empty email instead of the placeholder, so the projects worker never copies `…@phone.spliteco.invalid` into group member lists. The notifications worker refuses any `.invalid` address outright.
- PS-2: the Firebase verifier is a copy of the projects worker's (`apps/identity-worker/src/phone/firebase.ts`); keep the two in step.
- PS-2: "email codes no longer create accounts" sits behind `EMAIL_SIGNUP=off` on the identity worker. It stays on until PS-4 ships the phone sign-up screens, so sign-up never breaks in between; PS-4 sets it off.

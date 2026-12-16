# Implementation status

| # | Milestone | State | PR |
|---|---|---|---|
| PS0 | The spec | Done | PS-1 |
| PS1 | Sign up and sign in with your phone | Server by SMS (PS-2, #116); sign-in page (PS-4); WhatsApp (PS-3) to come | #116 |
| PS2 | Every account has a verified phone | Phone gate (PS-5) | |
| PS3 | Email and Google are optional extras | Add a verified email (PS-6) | |

## Departures from the design

- PS-2: the profile and session report `email: null` and `hasEmail: false` for a phone account, as designed. The actor identity hands to other workers (`/v1/auth/resolve`) carries an empty email instead of the placeholder, so the projects worker never copies `…@phone.spliteco.invalid` into group member lists. The notifications worker refuses any `.invalid` address outright.
- PS-2: the Firebase verifier is a copy of the projects worker's (`apps/identity-worker/src/phone/firebase.ts`); keep the two in step.
- PS-2: "email codes no longer create accounts" sits behind `EMAIL_SIGNUP=off` on the identity worker. It stays on until PS-4 ships the phone sign-up screens, so sign-up never breaks in between; PS-4 sets it off.
- PS-4: the sign-in page leads with the phone. Create account: phone number, SMS code, name, optional UPI ID. Sign in: phone code, Google, or "Sign in with email instead" for accounts with an email; an unknown email offers to create an account by phone. `EMAIL_SIGNUP` is off from this PR on.
- PS-5: after sign-in the app reads `GET /splits/phone`. An account without a verified number, when a way to verify is on, gets a full-screen "Verify your phone" over the app, using Account → Phone number's own component, with Sign out. It's an overlay rather than a separate screen so the iOS native tab bar steps aside as it does for sheets. Any failure to read the phone lets the person in.
- PS-6: adding an email needs no table. `POST /v1/auth/email/start` returns a ticket signed with `OAUTH_STATE_SECRET` (user, address, code hash, expiry), and `complete` checks it. Limits come from `identity_security_events` (`email.verify.sent/failed/completed`): one code every 30 s, 5 an hour, 5 wrong tries, 10 minutes, one use. The email goes through a new `auth.verify_email` template.

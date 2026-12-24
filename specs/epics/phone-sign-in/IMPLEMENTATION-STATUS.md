# Implementation status

| # | Milestone | State | PR |
|---|---|---|---|
| PS0 | The spec | Done | PS-1 |
| PS1 | Sign up and sign in with your phone | Server by SMS (PS-2, #116); sign-in page (PS-4); WhatsApp (PS-3) to come | #116 |
| PS2 | Every account has a verified phone | Phone gate (PS-5) | |
| PS3 | Email and Google are optional extras | Done: add a verified email (PS-6), link Google (PS-7) | |
| PS4 | People you imported join as themselves | PS-9 | |

## Departures from the design

- PS-2: the profile and session report `email: null` and `hasEmail: false` for a phone account, as designed. The actor identity hands to other workers (`/v1/auth/resolve`) carries an empty email instead of the placeholder, so the projects worker never copies `…@phone.spliteco.invalid` into group member lists. The notifications worker refuses any `.invalid` address outright.
- PS-2: the Firebase verifier is a copy of the projects worker's (`apps/identity-worker/src/phone/firebase.ts`); keep the two in step.
- PS-2: "email codes no longer create accounts" sits behind `EMAIL_SIGNUP=off` on the identity worker. It stays on until PS-4 ships the phone sign-up screens, so sign-up never breaks in between; PS-4 sets it off.
- PS-4: the sign-in page leads with the phone. Create account: phone number, SMS code, name, optional UPI ID. Sign in: phone code, Google, or "Sign in with email instead" for accounts with an email; an unknown email offers to create an account by phone. `EMAIL_SIGNUP` is off from this PR on.
- PS-5: after sign-in the app reads `GET /splits/phone`. An account without a verified number, when a way to verify is on, gets a full-screen "Verify your phone" over the app, using Account → Phone number's own component, with Sign out. It's an overlay rather than a separate screen so the iOS native tab bar steps aside as it does for sheets. Any failure to read the phone lets the person in.
- PS-6: adding an email needs no table. `POST /v1/auth/email/start` returns a ticket signed with `OAUTH_STATE_SECRET` (user, address, code hash, expiry), and `complete` checks it. Limits come from `identity_security_events` (`email.verify.sent/failed/completed`): one code every 30 s, 5 an hour, 5 wrong tries, 10 minutes, one use. The email goes through a new `auth.verify_email` template.
- PS-7: Account → Google links the Google account in an ID token from Google's in-page button (`POST /v1/auth/oauth/google/link`), unlinks it (`DELETE`), and `GET /v1/auth/identities` lists what's linked. An account with no email takes Google's verified email when no other account has it. In the phone apps Google's in-page button can't run, so the page says to link on the website. Departure: unlinking is in, though the design only named linking; the phone always remains a way in.
- PS-8: Google sits on the Email page (Account → Email and Google) rather than in a row of its own, since linking Google can also give you its email.
- PS-9: `split_placeholder_phones` (migration 390) holds a number for a person with no account. `PUT /groups/{id}/people/{person}/phone` binds it, or makes the current owner of that verified number that person at once; `POST …/friend` makes a known friend that person (the existing claim, with the email check skipped since you chose them). Whoever later verifies the number becomes the person: the projects worker runs that on every `GET /splits/phone` and after a phone verify, which covers a phone sign-up because the app reads the phone right after. The projects worker can deploy before migration 390, so every read of the table tolerates its absence.
- PS-10: signing in and signing up are one flow of centred, one-question screens. The first asks for the mobile number, with a country code (India by default); there is no "sign in or create account" choice, because the server already knows whether a number has an account. Google and email sit under it. "Verify your phone" and Account → Phone number use the same number and code fields, and a code submits itself on the sixth digit.
- PS-10: when Google's account card fails in the Android app, the app no longer opens a browser by itself; the page says so and offers the browser as a button. The failure seen on the release build is Google's "not registered to use OAuth2.0": the owner step in `apps/mobile/docs/runbook.md` (an Android OAuth client with the release key's SHA-1) is still to do.

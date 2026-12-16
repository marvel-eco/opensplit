# Design

## 1. Who owns a phone number

A verified number already lives in `split_phone_numbers` (MB-11): one per person, unique, verified by Firebase SMS or a WhatsApp code, with the person's "find me" switch. Sign-in by phone **reads and writes that same table**. The identity worker and the projects worker share one D1 database, so:

- signing in with a phone code looks the number up in `split_phone_numbers` and signs in its `user_id`;
- signing up writes the new person's number there, verified, findable by default, exactly as Account → Phone number would;
- a number verified in Account → Phone number (MB-11) works for signing in at once, with nothing to sync.

**Rejected:** a second copy of the number in `identity_auth_identities` (provider `phone`). It would need syncing both ways between two workers that have no service binding to each other, and a number could drift between "verified for contacts" and "verified for sign-in". Reading the projects table from identity crosses a context boundary; one source of truth is worth it, and the shared columns are only `user_id`, `e164`, `phone_hash`, `findable`, `verified_at`, `updated_at`.

## 2. Proving the number at sign-in

The same two ways as MB-14, now without a signed-in user:

- **Firebase SMS.** The page gets a Firebase ID token for the number and posts it to `POST /v1/auth/phone/sms`. The identity worker checks it exactly as `firebase-phone.ts` does (Google's keys, project, age, phone sign-in). The verifier is copied into the identity worker; it depends on nothing but `@saas/contracts`.
- **WhatsApp code.** `POST /v1/auth/phone/start` sends a 6-digit code through Evolution API; `POST /v1/auth/phone/complete` checks it. Codes live in a new `identity_phone_challenges` table (hash only), with the same limits as email codes (MB-18): one send every 30 s, 5 an hour per number, 5 wrong tries, 10 minutes. The Evolution adapter is copied into the identity worker, which gets the `EVOLUTION_*` settings.

`GET /v1/auth/phone/methods` says which ways are switched on, so the page offers SMS first and WhatsApp as the backup, like Account → Phone number.

## 3. Signing up

A proven number with no account starts a sign-up: the response says `needsName`, the page asks for a name, and the same proof (the Firebase token, or the still-valid WhatsApp challenge) is sent again with the name. The account is created, the number written to `split_phone_numbers`, and a session returned. Nothing is created until the name is given.

## 4. Accounts without email

`identity_users.email` is `NOT NULL` with a unique `email_lower`, and other workers carry the actor's email (`x-actor-email`, invitations). A phone account gets a **placeholder** email, `<userId>@phone.spliteco.invalid`:

- `.invalid` can never be delivered (RFC 2606); notifications skip it;
- the profile reports `email: null` and `hasEmail: false` for it, and the console never shows it;
- invitations by email simply never match it.

**Rejected:** making `email` nullable. SQLite can't drop `NOT NULL` without rebuilding `identity_users`, which three tables reference by foreign key, in a live D1 database, and every reader of the actor's email would need a null path at once. The placeholder can be replaced by a real, verified email at any time (PS-6).

## 5. Email sign-in and Google

- An **email code** signs in an existing account. For an unknown email it answers `no_account` and sends nothing; the page offers sign-up by phone. This tells someone whether an email has an account; SplitEco already says as much at sign-up, and the MB-18 limits cap how fast anyone can ask.
- **Google** keeps creating an account for a verified Google email, then the phone gate (PS-5) applies.

## 6. The phone gate

After any sign-in, the console reads `GET /splits/phone`. Without a verified number it shows a full-screen "Verify your phone" step, using the same component as Account → Phone number, and opens the app once the number is verified. The gate is in the console only: the API doesn't refuse calls from accounts without a phone, so older clients keep working.

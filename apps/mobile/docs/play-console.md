# mobile-android — Google Play Console answers

What to type into Play Console for SplitEco (`eco.marvel.spliteco`). Each answer
follows from what the app and the servers do today; check this page again when a
feature starts collecting something new. The person who submits the forms is
responsible for the answers, so read them before you send them.

## Links

| Field | Value |
|---|---|
| Privacy policy | `https://spliteco.app/privacy` |
| Account deletion | `https://spliteco.app/delete-account` |
| Terms | `https://spliteco.app/terms` |
| Website | `https://spliteco.app` |
| Support email | `support@spliteco.app` (make sure it receives mail) |

## Store listing

- **App name** (30 characters at most): `SplitEco: Split Expenses`
- **Short description** (80 at most): `Split bills with friends and groups, see who owes whom, and settle up by UPI.`
- **Category**: Finance. **Contains ads**: No.
- **Full description**:

  > SplitEco keeps track of shared expenses, so nobody has to.
  >
  > • Make a group for a trip, a flat or a night out, and add people by name. They can join later.
  > • Split equally, by exact amounts, by percentages, by shares or item by item.
  > • Photograph a receipt and let SplitEco read the total and the items.
  > • See who owes whom, with debts combined into fewer payments.
  > • Settle up in your own UPI app. SplitEco fills in the ID and the amount; it never holds or moves your money.
  > • Bring your groups over from Splitwise with a CSV file, and export yours at any time.

- **Graphics still needed from the owner**: 512 × 512 icon (render
  `assets/icon-only.png` at that size), a 1024 × 500 feature graphic, and at
  least two phone screenshots, with made-up names and amounts.

## App access (for Google's reviewer)

Choose **All or some functionality is restricted**. Signing in needs a code sent
to a phone, which a reviewer can't receive. In Firebase (project
`eyetracker-2131e`) → Authentication → Sign-in method → Phone → **Phone numbers
for testing**, add a made-up number and a fixed code, sign in with it once so the
account exists, and type both into the App access form. Don't write them in this
repository.

## Data safety

**Does your app collect or share any of the required user data types?** Yes.
**Is all of the data encrypted in transit?** Yes (HTTPS only).
**Do you provide a way to request that data is deleted?** Yes, the link above.

Collected (none is sold, and none is used for advertising):

| Data type | Required? | Purposes | Where it comes from |
|---|---|---|---|
| Name | Required | App functionality, Account management | sign-up |
| Email address | Optional | App functionality, Account management | Account → Email and Google |
| Phone number | Required | App functionality, Account management, Fraud prevention and security | sign-in |
| User IDs | Required | App functionality, Account management | the account's own id |
| Other financial info | Optional | App functionality | expenses, balances, payments recorded, UPI ID |
| Photos | Optional | App functionality | receipts, profile photo |
| Contacts | Optional | App functionality | hashed phone numbers, only when the person looks for friends; a name when they add someone |
| Other user-generated content | Optional | App functionality | groups, notes, comments |
| Device or other IDs | Optional | App functionality | push token, when notifications are on |

Notes for the form:

- **Contacts**: the match is made in memory and the hashes are not stored, but the
  names people add from their contacts are, so answer that it is **not**
  processed ephemerally.
- **SMS or MMS**: not collected. The app reads one text on the phone, after
  Android's own prompt, and takes the 6 digits. The message is not sent anywhere.
- **Location**: the app never asks for it and has no location permission. Sign-ins
  keep an IP address for security, without working out a place from it.
- **User payment info** (card or bank numbers): not collected. Payments happen in
  the person's UPI app.
- **Shared**: Cloudflare, Firebase and Anthropic handle data for SplitEco as
  service providers, which the form does not count as sharing. What people put in
  a group is seen by its members because they chose to put it there. The owner
  should confirm that the agreements with these providers fit that.

## Permissions

| Permission | Why | Declaration form? |
|---|---|---|
| `CAMERA` | photograph a receipt | No |
| `READ_CONTACTS` | find friends already on SplitEco, after a card that explains it and Android's prompt | Check Policy → App content: Play may ask why the system picker is not enough. Answer: matching needs every number, which one picked contact can't give |
| `POST_NOTIFICATIONS` | expense and payment notifications | No |
| `USE_BIOMETRIC`, `USE_FINGERPRINT` | come with Google's sign-in library; the app doesn't use them itself | No |
| `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK`, Firebase's receive permission | the app and its notifications | No |

The app asks for **no SMS permission**. Codes are read through Google's SMS User
Consent API (MB-28), so the SMS and Call Log declaration does not apply. There is
no advertising ID: answer **No** to "Does your app use advertising ID?".

## Other declarations

- **Financial features**: SplitEco records who owes whom and opens UPI apps. It
  offers no loans, holds no money and makes no payments. Pick the option that
  says the app provides none of the listed financial features, unless a listed
  one describes bill splitting.
- **Target audience**: 18 and over.
- **Content rating questionnaire**: a utility app; no violence, sexual content,
  gambling or drugs. People can interact and share content (comments, photos),
  only inside groups they belong to.
- **Government app**: No. **News app**: No. **Health features**: none.

## The app's signature

- Play signs what it delivers with its own key. After the first upload, copy the
  SHA-1 from **App integrity → App signing** and add it as a second Android OAuth
  client (see the runbook), or Continue with Google fails in the Play version.
- Reading the text code does **not** depend on the signature. Google's other
  method, the SMS Retriever, fills the code in without a tap, but the text must
  end with an 11-character hash made from the signature. Our codes are sent by
  Firebase's web sign-in, whose text we can't change.

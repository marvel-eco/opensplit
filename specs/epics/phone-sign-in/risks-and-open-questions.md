# Risks and open questions

- **Locked out after the switch.** Older accounts keep email and Google sign-in, so none is locked out; the gate only asks for a phone after they're in.
- **Neither Firebase nor Evolution configured.** Phone sign-up is then impossible; the sign-up screen says so and points to Google, which then can't pass the gate. Firebase SMS is configured on prod (MB-17); WhatsApp isn't yet.
- **Firebase SMS cost.** Every sign-up and phone sign-in sends an SMS. WhatsApp stays the no-cost backup once Evolution is set up.
- **Cross-context table.** Identity reads and writes `split_phone_numbers` (design §1). A change to that table must now consider both workers.
- **Placeholder emails** must never be shown or mailed. Covered by `hasEmail` and a notifications guard; a missed reader would show `…@phone.spliteco.invalid`.
- **Email enumeration.** Email sign-in says when no account exists (design §5).
- **Shared number, two people.** A number belongs to one account. Verifying it on another account moves it (MB-11), which also moves phone sign-in.

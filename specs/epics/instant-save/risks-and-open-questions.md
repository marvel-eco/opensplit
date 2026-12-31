# Risks and open questions

## Risks
- **A split is saved twice.** *Mitigation:* the id is made on the device and stored by the server, so a repeat finds the first.
- **The balance shown at once is wrong.** *Mitigation:* it is worked out only where the sum is exact, and checked against the server's in shared examples; otherwise the old figure stays until the answer.
- **A save is refused after the window has closed.** The row stays with the reason, and Open it brings the form back.

## Open questions (default in bold)
1. Several people and no group: where does the split land? **All expenses.**

# Implementation plan

| Milestone | Task | What lands | Where |
|---|---|---|---|
| AP1 | AP-1 | The website's Add expense starts in the right place and picks people with ready answers. | website |
| AP2 | AP-2 | The iPhone app's Add expense starts in the right place and picks people with ready answers. | iPhone |
| AP2 | AP-3 | The Android app's Add expense starts in the right place and picks people with ready answers. | Android |

Each task is one pull request. The merge deploys stage, then prod, so the server
task goes first and every client keeps working against both the old and the new
server. Phone app tasks build on the native-app pull requests #177 to #181.

## Done when
**AP-1. Ready answers on the website.**
- up to four suggestions, each with its reason, and none picked until one is tapped
- typing a name also lists the groups that person is in, and a shared group is offered when everyone picked is in it
- for ten minutes after a save the same group or people are there; after that, or after a reload, Personal
- the box, the line under it and the Save button say where the split goes
- the rules are plain functions with tests, and the examples are shared with the phone apps

**AP-2. Ready answers on the iPhone.**
- picking a person shows that person; the cause of the old fault is written down
- several people without a group can be picked, saved, changed and repeated
- the shared examples pass

**AP-3. Ready answers on Android.**
- several people without a group can be picked, saved, changed and repeated
- the shared examples pass

# Implementation plan

| Milestone | Task | What lands | Where |
|---|---|---|---|
| UG0 | UG-1 | The doc sets, epics and task contracts of the five December 2026 epics | spec |
| UG1 | UG-2 | Every splits route treats a split or payment without a group as visible to the people in it, and to nobody else. | server |
| UG2 | UG-3 | A person's page on the website lists every split and payment the two of you share, with or without a group. | website |
| UG3 | UG-4 | The iPhone app's page for a person lists every split and payment you share, and its notifications open them. | iPhone |
| UG3 | UG-5 | The Android app's page for a person lists every split and payment you are both in, loads older ones, and its notifications open them. | Android |

Each task is one pull request. The merge deploys stage, then prod, so the server
task goes first and every client keeps working against both the old and the new
server. Phone app tasks build on the native-app pull requests #177 to #181.

## Done when
**UG-2. The server shows a split without a group to everyone in it.**
- the list, one expense, history, comments, receipt, balances, friends, payments, activity, insights and export include it for each person who paid or has a share, whichever space it was added in
- older splits need no backfill to show
- a person who isn't in it gets 404 for its id and never sees it in a list; an expense with only its creator in it stays private
- adding, changing, commenting on and deleting one notifies and refreshes everyone in it
- GET /splits/expenses?friendId= returns what the caller and that friend share, across spaces
- tests cover all of it with four people in four spaces

**UG-3. The website lists every split you share with a person.**
- Shared groups has one more line, Without a group, and the lines add up to the balance on top
- each row says who paid and what it means between the two of you
- a notification about a split without a group opens that split
- no raw account id shows as a name

**UG-4. The iPhone's page for a person lists every split you share.**
- a split with one person and no group is on that person's page, with who paid and what is owed
- the check behind 'Overall evens out debts' counts splits without a group
- a split without a group can be changed and repeated
- unit tests cover one person, two people, a group and no group together, and no shared group

**UG-5. Android's page for a person shows only what you share.**
- expenses the other person is in without you don't show
- the Without a group line is there and the lines add up to the balance
- a split without a group can be changed and repeated

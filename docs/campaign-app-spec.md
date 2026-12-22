## Problem Statement

The Terminal State character sheet is a standalone file. A group playing a Campaign has to pass sheet JSON files around by hand to keep characters, so the GM cannot see how everyone is doing, players lose work, and nobody can look back at how a character changed across Scenarios. I want a small online app, built alongside the standalone sheet, that stores characters for a Campaign without forcing anyone to create an account.

## Solution

A Cloudflare app that serves the same character sheet and adds cloud saving. A GM creates a Campaign and gets a GM link and a Join link. Players open the Join link, build a character with the existing builder, and receive a personal Edit link. Characters autosave. The GM sees a Roster of everyone's summary, runs Scenarios, and freezes a Snapshot of each participant at the start and end of a Scenario. Deleted things can be restored for 30 days. The standalone sheet keeps working offline with no cloud code in it.

## User Stories

1. As a GM, I want to create a Campaign with a name, so that my group's characters live in one place.
2. As a GM, I want a GM link when I create a Campaign, so that I can manage it without an account.
3. As a GM, I want a Join link for my Campaign, so that I can invite players by sending one URL.
4. As a GM, I want to re-issue the GM link, so that I can recover if it leaks.
5. As a GM, I want to re-issue the Join link, so that I can stop new people joining.
6. As a GM, I want to re-issue a single character's Edit link, so that a lost or leaked link can be replaced.
7. As a Player, I want to open the Join link and start a new character, so that I can join without signing up.
8. As a Player, I want the character builder to run when I join, so that I create my character by the rulebook.
9. As a Player, I want my Edit link shown clearly when my character is created, so that I know to save it.
10. As a Player, I want to be told that the Edit link is shown only once, so that I do not lose access by accident.
11. As a Player, I want to reopen my character from my Edit link on any device, so that I can play from anywhere.
12. As a Player, I want my changes to save automatically, so that I never lose a session's progress.
13. As a Player, I want to see whether my sheet is saved, saving or failed, so that I can trust it.
14. As a Player, I want to be warned if the character changed elsewhere since I loaded it, so that I do not silently overwrite the GM's edits.
15. As a Player, I want to choose between reloading and overwriting after a conflict, so that I decide which version wins.
16. As a Player, I want to export my character to a file from the app, so that I keep my own backup.
17. As a Player, I want to import a sheet JSON file as my character, so that I can bring in a character built offline.
18. As a Player, I want to print my sheet from the app exactly as from the standalone file, so that table play is unchanged.
19. As a Player, I want the sheet in the app to behave exactly like the standalone sheet, so that I do not learn two tools.
20. As a Player, I want to see which Campaign my character belongs to, so that I know where it is stored.
21. As a Player, I want to be unable to see or edit other players' characters through my link, so that my character is private to me and the GM. (Amended: a Player still cannot edit other characters or see their sheets. If the GM switches on the party view, a Player can see a read-only summary of name, Concept, Profession and Humanity type. See issue 19.)
22. As a GM, I want to see a Roster of all characters in my Campaign, so that I can check the party at a glance.
23. As a GM, I want each Roster row to show name, Concept and Profession, Humanity type and Social status, so that I can tell characters apart.
24. As a GM, I want each Roster row to show current Health, Resolve and Firewall, so that I can see who is hurt, stressed or compromised.
25. As a GM, I want each Roster row to show Rep, Cred and last saved time, so that I can see who is broke and who is active.
26. As a GM, I want to open any character on the sheet and edit it, so that I can fix mistakes and apply rulings.
27. As a GM, I want to add a blank character to the Campaign, so that I can prepare NPCs or help a new player.
28. As a GM, I want to import a character from a sheet JSON file, so that I can bring in existing characters.
29. As a GM, I want to create a Scenario inside a Campaign with a name, so that I can organise adventures.
30. As a GM, I want to write notes on a Scenario, so that I record what happened.
31. As a GM, I want to choose which characters take part in a Scenario, so that the record shows who played.
32. As a GM, I want to freeze a start Snapshot of every participant when a Scenario begins, so that I know where each character started.
33. As a GM, I want to freeze an end Snapshot of every participant when a Scenario ends, so that I can see how they changed.
34. As a GM, I want to view a Snapshot as a read-only sheet, so that I can compare it to the live character.
35. As a GM, I want to restore a character from a Snapshot, so that I can roll back a mistake or a lost character.
36. As a GM, I want Advancement Points to stay a number I type on the sheet, so that the app does not impose its own rules.
37. As a GM, I want to delete a character and be able to restore it, so that a mis-click is not a disaster.
38. As a GM, I want to delete a Scenario and be able to restore it, so that I can tidy up safely.
39. As a GM, I want a trash list showing deleted items and how long they remain recoverable, so that I know what can be restored.
40. As a GM, I want deleted items purged after 30 days, so that the Campaign does not fill with clutter.
41. As a GM, I want to see the Campaign's Scenarios in order, so that I can follow the story.
42. As a developer, I want the standalone sheet to contain no cloud code, so that it stays a single offline file.
43. As a developer, I want the app to serve the very same sheet file, so that rule fixes land in both places at once.
44. As a developer, I want older stored characters to keep loading after the sheet changes, so that updates never break a Campaign.
45. As the owner, I want merging to the main branch to test and deploy the app, so that publishing stays simple.

## Implementation Decisions

- **Two hosts, one sheet.** The standalone sheet remains the single source of truth and contains no cloud code. The app serves that same file and injects a small host script into the page. The sheet exposes two hooks, one to collect its state and one to apply a saved state, plus a change notification. The host script uses only those. An iframe and a fork were rejected (see the ADR on one sheet, two hosts).
- **Access without accounts.** Each character has a secret Edit link. Each Campaign has a GM link and a Join link. Tokens are random 128-bit values stored hashed, so a database leak does not reveal links. A GM can re-issue any link. The GM link implies edit rights on every character in its Campaign. (See the ADR on link-based access.)
- **Joining.** Opening the Join link creates a blank character in that Campaign, runs the builder, and shows the new Edit link once. The GM can also create blank characters and import sheet JSON files.
- **Storage.** A Worker with D1. Entities: Campaign, Scenario, Character record, Snapshot, link tokens. A Character record holds the sheet JSON as one value, a schema version, a revision number, and summary columns for the Roster (name, Concept, Profession, Humanity type, Social status, current Health, Resolve and Firewall, Rep, Cred, last saved). Current Health, Resolve and Firewall are the maximum minus the damage already ticked.
- **Saving and conflicts.** The sheet autosaves shortly after each change. Each save sends the revision it was based on. The server rejects a save when the revision is stale, and the sheet shows a conflict banner offering to reload or overwrite. Overwrite sends the newer revision explicitly.
- **Scenarios and Snapshots.** A Campaign contains Scenarios. A Scenario holds a name, notes, participants, and a start and end Snapshot per participant. A Snapshot is a read-only copy of a Character record's sheet JSON at the moment it was frozen. Restoring from a Snapshot replaces the live sheet JSON and bumps the revision. Advancement Points are not tracked by the app.
- **Deleting.** Characters and Scenarios are soft-deleted with a timestamp. The GM can restore from a trash list for 30 days. A scheduled job purges expired items.
- **Compatibility.** The sheet JSON carries a schema version. The sheet already tolerates missing and unknown fields when loading, so older stored characters load after the sheet changes.
- **App pages.** Campaign pages (GM dashboard, Roster, Scenario list and detail, trash, Join page) are plain HTML and vanilla JavaScript served by the Worker. No framework and no build step, consistent with the sheet. The solo journal's editor is the one exception (ADR 0005).
- **Deployment.** GitHub Actions: pull requests run the tests and deploy to a staging copy with its own database; a push to the main branch (or a manual run) runs the tests, then applies the D1 migrations and deploys, with no approval step. The Cloudflare API token and account id are repository secrets set by the owner. A manual deploy with the command line tool still works. (This replaced an earlier manual-only decision.)
- **Repository layout.** The app lives in a folder in this repository. The standalone sheet stays at the repository root.

## Testing Decisions

- **What makes a good test.** Test external behaviour through the Worker's HTTP interface and the sheet's visible behaviour. Do not test internal functions, table layout or page markup.
- **New seam: the Worker HTTP interface**, called through its fetch handler against a local D1 database in the Workers test pool. Tests cover: creating a Campaign and receiving links, joining and receiving an Edit link, that an Edit link edits only its own character, that the GM link edits all, that wrong or re-issued links are rejected, revision conflicts on save and the overwrite path, the Roster summary values including current Health, Resolve and Firewall, Scenario creation with start and end Snapshots, restore from a Snapshot, soft delete, restore and purge after 30 days, importing sheet JSON, loading an older schema version, and that the served page contains the injected host script while the standalone file does not.
- **Existing seam: the sheet's own behaviour**, covered by the existing headless-Chrome checks. The hooks (collect, apply, change notification) are covered here, with new checks that applying then collecting round-trips a sheet and that the change notification fires on edits.
- **Prior art.** The existing headless-Chrome checks that drive the sheet and the builder and assert on field values. Worker tests follow the same style: act through the public interface, assert on outcomes.
- **Not tested separately.** The thin app pages.

## Out of Scope

- Realtime sync between users.
- Accounts, passwords and email sign-in.
- Awarding Advancement Points, or any rules automation beyond the sheet.
- Full edit history of every save.
- A front-end framework.
- A preview environment per pull request (there is one shared staging copy).
- Sharing characters between Campaigns.

## Further Notes

- The owner sets the Cloudflare API token and account id as repository secrets. The agent cannot create or store the token.
- A lost Edit link means the GM re-issues it. This is the accepted cost of having no accounts. A GM who saved the Campaign to their email can sign in and replace a lost GM link (ADR 0004).
- Terms used here are defined in the project glossary. The two ADRs record why the sheet is shared and why access is by link.
- This spec was drafted locally because no issue tracker has been configured yet. It is ready to publish with the `ready-for-agent` label once a tracker exists.

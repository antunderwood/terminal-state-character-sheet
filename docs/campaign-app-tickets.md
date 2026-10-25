# Campaign app tickets (approved breakdown, not yet published)

Source: `docs/campaign-app-spec.md`. Publish as one ticket per entry, blockers first, with the `ready-for-agent` label, once a tracker is configured.

1. **Sheet host hooks and schema version.** Blocked by: none. The standalone sheet exposes collect, apply and a change notification and stamps its JSON with a schema version, with no cloud code. Headless checks prove apply then collect round-trips a sheet and older saved sheets still load.
2. **Worker skeleton, Campaigns and links.** Blocked by: none. A Worker with a local D1 database and the Worker test setup serves the sheet with the host script injected (the standalone file untouched). Creating a Campaign returns a GM link and a Join link, with tokens stored hashed. This introduces the Worker HTTP test seam.
3. **Join, save and reopen a character.** Blocked by: 1, 2. A Player opens the Join link, the builder runs, and an Edit link is shown once. Reopening from it loads the character. Autosave shows saved, saving and failed status. An Edit link reaches only its own character.
4. **Save conflicts.** Blocked by: 3. Saves carry a revision. A stale save is rejected and the sheet shows a conflict banner offering reload or overwrite.
5. **GM Roster and GM editing.** Blocked by: 3. The GM link shows the Roster with summary rows (name, Concept and Profession, Humanity type, Social status, current Health, Resolve and Firewall, Rep, Cred, last saved). The GM can open and edit any character and add a blank one.
6. **Import and export.** Blocked by: 3. Players and the GM can import a sheet JSON file as a character, and anyone can export their character from the app.
7. **Re-issue links.** Blocked by: 3. The GM can replace the GM link, the Join link or one character's Edit link, and the old link stops working.
8. **Scenarios.** Blocked by: 5. The GM creates Scenarios with a name and notes, chooses participants and sees them in order.
9. **Snapshots and restore.** Blocked by: 8. Start and end Snapshots per participant, viewing a Snapshot as a read-only sheet, and restoring a character from one.
10. **Trash and restore.** Blocked by: 8. Soft delete for characters and Scenarios, a trash list, restore within 30 days, and a purge job after that.
11. **Deploy and smoke test.** Blocked by: 4, 6, 7, 9, 10. Deployment config, D1 migration, deploy notes and a live smoke test. Needs the owner's one-time Cloudflare login.

Tickets 4, 5, 6 and 7 can run in parallel once 3 is done.

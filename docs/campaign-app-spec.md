# Campaign app spec

A Cloudflare app, built in parallel with the standalone sheet, that stores characters for a Campaign. Terms are defined in `GLOSSARY.md`. Decisions are in `docs/adr/0001-one-sheet-two-hosts.md` and `docs/adr/0002-link-based-access.md`.

## Shape

- Lives in this repo under `app/`. The standalone `terminal-state-character-sheet.html` at the root is the single source of truth and stays free of cloud code.
- A Worker serves that HTML as a static asset and injects a host script with HTMLRewriter. The script adds a cloud toolbar (Save status, link, campaign name). The sheet exposes `collect` and `apply` hooks for it.
- Storage is D1. Each Character record holds the sheet JSON in one column, a schema version, and summary columns for the Roster. No realtime sync, a refresh shows the latest.
- Campaign pages (GM dashboard, Roster, Scenarios, Join page) are plain HTML and vanilla JS served by the Worker. No framework, no build step.
- Deploy with a manual `wrangler deploy`. A one-time `wrangler login` is needed from the user.

## Behaviour

- **Access:** no accounts. Each character has an Edit link, each Campaign a GM link and a Join link. Tokens are random 128-bit values stored hashed. The GM can re-issue any link.
- **Join:** a Player opens the Join link, creates a character (the builder runs), and is shown the new Edit link once. The GM can also add blank characters and import characters from sheet JSON files.
- **Permissions:** an Edit link edits that character only. The GM link views and edits every character in the Campaign and manages Scenarios.
- **Saving:** autosave shortly after each change, with a version check. If the record changed elsewhere the sheet shows a conflict banner offering reload or overwrite.
- **Scenarios:** a Campaign contains Scenarios. A Scenario holds a name, notes, the participating characters, and Snapshots of each participant at its start and end. Snapshots are read-only copies of the sheet JSON. Advancement Points stay a number typed on the sheet.
- **Roster:** one row per character from summary columns: name, Concept and Profession, Humanity type, Social status, current Health, Resolve and Firewall (maximum minus ticked damage), Rep and Cred, last saved.
- **Deleting:** characters and Scenarios are soft-deleted. The GM can restore from a trash list for 30 days, then they are purged.
- **Compatibility:** the sheet JSON carries a schema version. The sheet already tolerates missing and unknown fields, so older stored characters load.

## Testing

Worker API tests with the Workers test pool (Vitest), a local D1, plus the existing headless-Chrome sheet checks. Deployment is verified after login.

## Out of scope

Realtime sync, accounts and passwords, Advancement Point awarding, full edit history, a front-end framework, automated deploys, a custom domain.

## Needs from the user

Run `wrangler login` once (suggest `! npx wrangler login` in the session) before the first deploy.

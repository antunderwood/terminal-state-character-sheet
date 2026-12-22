# Campaign app

A Cloudflare Worker with a D1 database. It serves `../terminal-state-character-sheet.html` (imported as a text module, nothing else from the repository root is bundled) with a host script injected before `</body>`, and stores Campaigns and their links. The standalone sheet is unchanged. See `../docs/adr/`.

Served at https://terminal-state.flying-ant.uk (custom domain route in `wrangler.jsonc`).

## Edit and Play modes

The host script adds an Edit | Play toggle to the sheet for Edit links and the GM's opened character. Play locks every `data-k` field that is not a tick box or toggle (the `tg` class): inputs become read-only with `aria-readonly`, selects disabled with `aria-disabled`. A MutationObserver re-applies the lock if the sheet re-renders fields, and values the sheet sets by script (builder, auto-fill, `TSSheet.apply`) still go through. The choice is kept in local storage under `ts-host-mode` only. In Play mode only (and only where the roller exists: Edit links and the GM's opened character) each attribute's die row and each of the 12 skill rows becomes a roll target (`data-ts-roll`, `role=button`, `tabindex=0`, pointer cursor, focus outline) that rolls at once in the dice panel, and so do the armor, Firewall, ammo and credit boxes; a delegated capture-phase click handler on the document lets clicks on locked inputs through (their pointer events are off, so the row gets them), and Enter or Space activate a focused target. The Condition tick box in an attribute row keeps its own click. Edit mode has no targets and no Roll buttons. The standalone sheet is unchanged.

## Local development

Requires Node.js 20 or later. No Cloudflare login is needed for any of this.

```sh
cd app
npm install
npm run types      # generates worker-configuration.d.ts (gitignored); rerun after editing wrangler.jsonc
npm test           # Worker tests against a local D1 in the Workers test pool
npm run typecheck  # optional
npm run dev        # applies migrations to the local D1, then serves on http://localhost:8787
```

From the repository root, `npm test --prefix app` also works. Local `npm run dev` data lives in `app/.wrangler/`; delete that folder to reset it. Tests use their own isolated database.

Try it:

```sh
curl -s -X POST localhost:8787/api/campaigns -H 'content-type: application/json' -d '{"name":"Neon Rain"}'
```

Open the returned `gmLink` or `joinLink` in a browser; the status badge bottom right shows which link was read.

## API

JSON over HTTP. Tokens are sent in the `x-link-token` header, never in the URL.

| Request | Result |
|---|---|
| `POST /api/campaigns` body `{"name": "..."}` | 201 `{name, gmLink, joinLink}`; links look like `<origin>/#gm=<token>` and `<origin>/#join=<token>` |
| `GET /api/campaign` with a GM token | 200 `{name, partyView}` (`partyView` is false until the GM switches it on) |
| `PUT /api/campaign/party-view` with a GM token, body `{"on": true}` or `false` | 200 `{partyView}`; 403 for a Join or Edit token, 400 for a body without a boolean |
| `GET /api/party` with a Join or Edit token | 200 `{characters: [{name, concept, profession, humanityType, mine}]}` for the live characters of that Campaign, `mine` true only for the caller's own character (Edit token); 403 `The GM has not shared the party` while the party view is off, and 403 for a GM token. Never returns sheet data, vitals, Rep, Cred or times |
| `GET /api/join` with a Join token | 200 `{name}` |
| `POST /api/join` with a Join token | 201 `{editLink}`; creates a character in that Campaign: blank, or the body `{"sheet": {...}}` imports a sheet JSON file (validated and size capped like a save, summary columns computed, a file without `_v` is fine; 400 for a sheet that fails the shape check below, 413 over 1,000,000 characters, nothing created on error). The link (`<origin>/#edit=<token>`) is returned this once; only its hash is stored |
| `GET /api/character` with an Edit token | 200 `{sheet, rev}` for that token's own character |
| `PUT /api/character` with an Edit token, body `{"sheet": {...}, "baseRev": <rev>}` or `{"sheet": {...}, "overwrite": true}` | 200 `{rev}`; replaces the sheet and increments `rev`. With `baseRev`, the save only happens if that is still the current revision, otherwise 409 `{error, rev}` with the current revision and nothing written (one atomic UPDATE). `overwrite: true` saves on top of whatever is current. One of the two is required (else 400). Sheets over 1,000,000 characters get 413, a sheet that fails the shape check gets 400 |
| `GET /api/roster` with a GM token | 200 `{characters: [{id, name, concept, profession, humanityType, socialStatus, health, resolve, firewall, rep, cred, updatedAt}]}`, one per character of that Campaign, oldest first. Read from summary columns only; a value the sheet does not have is `null` |
| `POST /api/roster/characters` with a GM token | 201 `{id, editLink}`; adds a character to the GM's Campaign: blank, or with `{"sheet": {...}}` imported as above. The Edit link is returned this once |
| `GET /api/roster/characters/<id>` with a GM token | 200 `{sheet, rev}` for any character of the GM's Campaign |
| `PUT /api/roster/characters/<id>` with a GM token | Same body, rules and responses as `PUT /api/character` (`baseRev` or `overwrite`, 409 on a stale save) |
| `GET /api/scenarios` with a GM token | 200 `{scenarios: [{id, name, notes, participants: [characterId], createdAt}]}`, in creation order |
| `POST /api/scenarios` with a GM token, body `{name, notes?, participants?}` | 201 with the Scenario. `name` is trimmed, 1 to 100 characters; `notes` at most 20,000 characters (default empty); `participants` are ids of characters of the GM's Campaign (repeats dropped). Anything else is 400 and nothing is written |
| `GET /api/scenarios/<id>` with a GM token | 200 with the Scenario |
| `PATCH /api/scenarios/<id>` with a GM token, body with any of `name`, `notes`, `participants` | 200 with the updated Scenario. Fields left out are unchanged; `participants`, when given, replaces the whole list. Same validation as create |
| `POST /api/scenarios/<id>/start` with a GM token | 200 with the Scenario, now `status: "running"`. Freezes a start Snapshot of every participant in one atomic batch with the status change. 409 unless the Scenario is `not_started`, and 409 (nothing written) if a participant is in the trash: restore them first, so every participant has both Snapshots. Participants can no longer be changed (`PATCH` with `participants` is 400) |
| `POST /api/scenarios/<id>/end` with a GM token | 200 with the Scenario, now `status: "ended"`, with an end Snapshot of every participant. 409 unless `running`, and 409 (nothing written) if a participant is in the trash |
| `GET /api/scenarios/<id>/snapshots` with a GM token | 200 `{snapshots: [{id, characterId, kind: "start" or "end", rev, schemaVersion, takenAt}]}` (no sheets) |
| `GET /api/snapshots/<id>` with a GM token | 200 `{id, scenarioId, characterId, kind, sheet, schemaVersion, rev, takenAt}`; the sheet exactly as it was when frozen. Snapshots have no write endpoint, and later edits to the live character never change them |
| `POST /api/snapshots/<id>/restore` with a GM token | 200 `{rev}`; replaces the live character's sheet, schema version and Roster summary columns with the Snapshot's and bumps `rev` in one UPDATE, so an editor holding the old revision gets the usual 409 with the new one. The Snapshot is kept. 404 if the Snapshot's character or Scenario is in the trash |
| the Snapshot endpoints for another Campaign's ids (or unknown) | 404; Edit and Join tokens get 403 |
| the Scenario endpoints for an id in another Campaign (or unknown) | 404 |
| `DELETE /api/roster/characters/<id>` or `DELETE /api/scenarios/<id>` with a GM token | 204; soft delete: the item leaves the Roster or Scenario list, a deleted character's Edit link answers 401 like an unknown token, and the item is hidden from the other's participant views. 404 for an unknown, already deleted or other-Campaign id |
| `GET /api/trash` with a GM token | 200 `{items: [{kind: "character" or "scenario", id, name, deletedAt, daysLeft}]}`, newest deletion first. `daysLeft` counts down from 30 |
| `POST /api/trash/characters/<id>/restore` or `POST /api/trash/scenarios/<id>/restore` with a GM token | 204; the item is back with its data, revision, Edit link and Scenario participations intact. 404 if it is not in the trash of the GM's Campaign |
| the trash endpoints with a Join or Edit token | 403 |
| `POST /api/rolls` with an Edit or GM token, body `{label, dice, modifier, characterId?, accuracyDie?, datalinkDie?, helpers?, passive?, fabricantLowSkill?, attribute?, gear?, reliabilityDie?, attack?, ammoDie?, styleSpent?, check?}` | 201 `{id, roller, label, request: {dice, modifier, accuracyDie?, datalinkDie?, helpers?, passive?, attribute?, gear?, reliabilityDie?, attack?, ammoDie?, styleSpent?, check?}, result, createdAt}` and the roll is added to the Campaign's roll log. `label` is a string of up to 100 characters, `dice` is up to two sizes from 6, 8, 10, 12 (the base dice as the sheet shows them, the attribute die already stepped down for its Condition, none when it is below D6), `modifier` a whole number from -6 to 6 (Steps). The Worker rolls with a cryptographic source. `accuracyDie` and `datalinkDie` are one size each; `helpers` is up to three skill-die sizes (a fourth is 400); `passive` is a boolean; `fabricantLowSkill` marks a Fabricant's skill below D8, which cannot be pushed; `attribute` (`body`, `flex`, `tech`, `cool`), `gear` (boolean) and `reliabilityDie` (6, 8, 10, 12) are stored in `request` and only matter to a push; absent extras are not stored. `result` is `{dice: [{size, value, kind}], zeroDice, successes, success, mishap, extraMishap, passive, style}`: base dice after stepping, highest first (`kind` "base", the only dice a Step modifier changes), then accuracy, datalink and helper dice (kinds "accuracy", "datalink", "helper"); 6 or higher is one success, 10 or higher on a D10 or D12 is two, and all dice add up; a 1 on every base die is a `mishap`, a 1 on an accuracy, datalink or helper die only sets `extraMishap`; `passive` echoes the request flag (a passive roll cannot be pushed); `style` is the surplus step-ups beyond two D12s; with no dice left 2D6 is rolled and both must succeed (`zeroDice`, one success). An Edit token rolls only as its own character (403 for another `characterId`). A GM token rolls as any live character of its Campaign via `characterId` (404 otherwise) or, without one, as `GM` (a free roll: dice entered by hand, `label` required, possibly no dice at all). An Edit token without a `characterId` rolls as its own character, never free. A Join token is 403. 400 for a bad body, 413 over 4096 characters. `attack` is how a weapon is used (`normal`, `rare`, `quick`, `burst`, `called`, `auto`, `follow`) and sets the number of accuracy dice; `ammoDie` is rolled after a burst, and in place of accuracy by `follow` (400 without it); `styleSpent` (whole successes) stops a push; `check` (`armor`, `firewall`, `ammo`, `credit`) rolls only `dice`, two of one size or 1 to 20 D6 for Firewall, with no Steps, and cannot be pushed. Never returns sheet data |
| `POST /api/rolls/:id/push` with the roll's own Edit token or a GM token of its Campaign | 200 with the same entry shape and `result.push` set: `{before, after, successes, success, anyOne, noIllEffect, surplusSuccesses, condition, styleGained, fumble, jam, reliability}`. Re-rolls only dice of kind `base`; all dice count in `after`. `condition` is `physical` (BODY, FLEX), `mental` (TECH, COOL) or null (success, or no stored `attribute`); `styleGained` is 1 on a failed push; `fumble` is a 1 on any die but a helper's after the push, `jam` the same with `gear`; a failed push with `gear` and a `reliabilityDie` rolls it into `reliability: {die, value, drops}` (`drops` on a 1); `glitch: {bonus}` is there only for a 1 after pushing a roll with a `datalinkDie`. The original `result` fields are kept and the sheet is never changed. 409 with `error` after a mishap, on a passive roll (`request.passive`), a Fabricant's skill below D8, a full-auto attack, a check, a roll with `styleSpent`, or a second push. 403 for a Join token or another character's roll on an Edit token, 404 for an unknown roll or another Campaign's |
| `GET /solo` | The solo page (`src/solo-page.html`). `#owner=<key>` creates an adventure, `#adventure=<token>` opens one. It holds no rulebook table text |
| `POST /api/solo` with the owner key in `x-owner-key`, body `{name}` | 201 `{name, link}`; the adventure's secret link, returned this once. 401 without a key, 403 for a wrong one. Only the key's SHA-256 is kept, in `vars.OWNER_KEY_HASH` in `wrangler.jsonc`, one per environment |
| `GET /api/solo` with an adventure token in `x-link-token` | 200 `{name, surveillance, survival, openEventId, events}`, the last 500 events, oldest first. 401 for any other kind of token |
| `POST /api/solo/queries` with an adventure token, body `{question, confidence, meter, typed?, stranger?, changed?}` | 201 `{event, surveillance, survival, openEventId}`. `confidence` is `very-unlikely` to `near-certain`, `meter` is `surveillance`, `survival` or `higher`, `typed` holds dice rolled by hand. A NO that can be pushed stays open and its twist waits. `stranger` lowers the die one Step at surveillance 4 or more. 409 while an answer is open, or with `repeated: true` for a question already asked, unless `changed` is true |
| `POST /api/solo/queries/<id>/push` (body `{typed?}`) or `/accept` with an adventure token | 201 as above. 409 unless that answer is open |
| `PUT /api/solo/meters` with an adventure token, body `{surveillance?, survival?}` | 201 as above; whole numbers from 0 to 12 |
| `POST /api/solo/keywords` (body `{question, changed?}`) or `/api/solo/keywords/<id>/again` with an adventure token | 201 as above. 409 for a second repeat, or for a question already searched |
| `GET /api/rolls` with a Join, Edit or GM token | 200 `{rolls: [{id, roller, label, request, result, createdAt}]}`, that Campaign only, newest first, at most 50 |
| `DELETE /api/rolls` with a GM token | 204, and every roll of that Campaign is deleted (other Campaigns are untouched). Join and Edit tokens are 403. The GM dashboard's "Clear roll log" button calls it after a confirmation. The daily scheduled job also deletes rolls older than 30 days (`purgeRolls` in `src/rolls.ts`, alongside `purgeTrash`); rolls hold no foreign key to characters, so purging the trash leaves nothing behind |
| `POST /api/reissue/gm` with a GM token | 200 `{gmLink}`; the new GM link, returned this once. The old GM token stops working immediately (the stored hash is replaced in one UPDATE, never both) |
| `POST /api/reissue/join` with a GM token | 200 `{joinLink}`; same, for the Campaign's Join link. Existing characters are unaffected |
| `POST /api/roster/characters/<id>/reissue` with a GM token | 200 `{editLink}`; same, for that one character's Edit link. No other character or link changes. An id in another Campaign (or unknown) gets 404 |
| `GET /api/recovery/email` with a GM token | 200 `{available, email, pending}`: the Campaign's recovery email and one still waiting for confirmation, masked (`a***@example.com`) or null. `available` is false when no Resend key is set |
| `PUT /api/recovery/email` with a GM token, body `{"email": "..."}` | 200 as above, and a confirmation email is sent. The address counts once confirmed; until then a confirmed one stays. 400 for a bad address, 429 over the limits, 502 if the email could not be sent, 503 without a Resend key |
| `DELETE /api/recovery/email` with a GM token | 204; the address and any waiting confirmation are deleted |
| `POST /api/recovery/confirm` with an emailed confirm token | 200 `{email}` (masked). Works once, within 24 hours; otherwise 401 |
| `POST /api/recovery/request` body `{"email": "..."}`, no token | 202 `{ok: true}` whether or not the address is known; a known one is emailed a sign-in link, within the limits. 400 for a bad address, 503 without a Resend key |
| `POST /api/recovery/sign-in` with an emailed sign-in token | 200 `{session, campaigns: [{id, name, createdAt}]}`, the Campaigns with that confirmed address. Works once, within 15 minutes; otherwise 401. `session` is a token for the next request, good for 15 minutes |
| `POST /api/recovery/campaigns/<id>/gm-link` with a session token | 200 `{gmLink}`; replaces that Campaign's GM link as `POST /api/reissue/gm` does. 404 for a Campaign without that address |
| the two GM character endpoints for an id in another Campaign (or unknown) | 404 |
| `DELETE` on any other path | 404, whatever the token |
| any of the above with a missing or unknown token | 401 |
| any of the above with a token of the wrong kind (an Edit token only works on the two character endpoints, a GM token only on the Campaign and Roster endpoints) | 403 |
| `GET /` | the sheet with the host script injected |

Migration `0004_scenarios.sql` adds `scenario` and `scenario_participant`. Both carry `campaign_id` and use composite foreign keys, so a participant row can only join a Scenario to a character of the same Campaign. Scenarios list by `created_at`, then insertion order.

Migration `0005_snapshots.sql` adds `scenario.status` (`not_started`, `running`, `ended`; with `started_at` and `ended_at`) and the `scenario_snapshot` table: one row per participant and kind (unique), holding the sheet JSON, schema version, the revision it was taken at, and when. Composite foreign keys tie each row to a Scenario and a character of the same Campaign. Nothing updates a Snapshot row, and the purge in `src/trash.ts` deletes them before their Scenario or character.

Migration `0006_trash.sql` adds `deleted_at` to `character` and `scenario` (NULL means live). A daily cron (`17 3 * * *` in `wrangler.jsonc`) runs the Worker's `scheduled` handler, which deletes everything deleted more than 30 days before the cron's scheduled time, plus the rows that reference it (Scenario participants; a purged character's Edit link goes with its row). `purgeTrash(env, now, retentionMs)` in `src/trash.ts` takes the clock and the window as arguments. Editing a Scenario's participants while a character is in the trash keeps that character's place, so a restore brings it back.

Sheet shape check (imports and saves): every value is a string, boolean or number, except `_ov` (a list of strings), `_b` (a plain object) and `_sketch` (a string); a present `_v` is a positive integer. Anything else is 400 and nothing is created or saved. Numbers are accepted (the Roster shows them as text); the sheet itself treats a value it does not recognise in a choice field as blank.

Migration `0009_recovery.sql` adds `recovery_email` (one confirmed address per Campaign), `recovery_token` (hashed, expiring) and `recovery_send` (what was sent, for the limits). The daily cron purges expired tokens and send records older than a day. See ADR 0004.

A Character record (migration `0002_character.sql`) keeps the sheet JSON as TEXT, its schema version (the sheet's `_v`), `rev`, and created and updated times. `rev` is the revision: saves state which one they are based on and a stale save is rejected (see the API table).

Migration `0003_roster_columns.sql` adds summary columns (name, concept, profession, humanity type, social status, health, resolve, firewall, rep, cred) that the Worker recomputes from the sheet on every save (`src/roster.ts`), in the same statement as the save, so the Roster never parses sheet JSON. Health, Resolve and Firewall are the maximum minus the ticked damage boxes within the maximum. There is no backfill (nothing was deployed before the columns existed): a character saved before them, only possible in a dev database, shows blank summary values until its next save.

In the browser the host script exposes `window.TSHost` (`link`, `api(path, init)`, `setStatus(text)`) next to the sheet's `window.TSSheet`, and drives the links:

- No link in the address: opens a Create a Campaign dialog (Campaign name, then Create Campaign). It shows the GM link and the Join link once, with Copy buttons and a warning, and "I have saved both, open the GM dashboard" switches to the GM link. "Use the sheet on its own" (or Esc) dismisses it and leaves the plain sheet, and the not-connected badge bottom right reopens it. Nothing is stored online until a Campaign is created.
- Lost GM link: the Create a Campaign dialog has "Lost your GM link?", which asks for the recovery email. The email's `#recover=<token>` link lists the Campaigns with that address, each with a New GM link button. A recovery email is added beside the links of a new Campaign or at the bottom of the GM dashboard, and confirmed at `#confirm=<token>`. These pages leave the sheet saved in this browser alone.
- `#join=<token>`: first offers Build a new character or Import a sheet file (the file goes up in the same request as the join), creates it, shows the Edit link once (with a warning and a copy button), switches the address bar to `#edit=<token>`, then starts the character builder. An imported character skips the builder.
- `#edit=<token>`: loads the character into the sheet and autosaves about 800 ms after each change. The badge bottom right shows Saved, Saving or Save failed (click it to retry). A character that fails to load is never overwritten: the badge then reads "click to retry" and clicking it loads again, it never saves a sheet that was not loaded for that character.
- `#gm=<token>`: shows the GM dashboard over the sheet: the Roster (name, Concept / Profession, Humanity type, Social status, current Health, Resolve and Firewall, Rep, Cred, last saved), an Add character button (shows the new Edit link once) and an Open button per character. An opened character is edited and autosaved like an Edit link character, through the GM endpoint, with the same badge and conflict banner. Back to Roster clears the sheet, so nothing of an opened character stays on it or autosaves. "Back to Roster" appears top right and waits for pending saves, then reloads the Roster. An Import character button next to Add character creates a character from a sheet file (the new Edit link is shown once), and each Roster row has an Export button that downloads that character's sheet.
- Scenarios (GM dashboard, under the Roster): a list in creation order with the number of participants, a name box to create one, and an editor for name, notes and one tick box per Roster character, saved with an explicit Save button.
- Scenario lifecycle and Snapshots (Scenario editor): Start Scenario and End Scenario buttons (each asks for confirmation and saves the form first; participant tick boxes are disabled once started), and under the form, per participant, their start and end Snapshots with View and Restore. View loads the Snapshot into the sheet with every input disabled, edits swallowed and no autosave, under a banner with Back to Scenario. Restore asks for confirmation, replaces the live character and refreshes the Roster.
- Trash (GM dashboard, under the Scenarios): each Roster row has Delete, and the Scenario editor has Delete Scenario, both after a confirmation. The Trash section lists deleted characters and Scenarios with the days left and a Restore button. The character Delete confirmation and each character row in the Trash say that after 30 days the character and its Snapshots are permanently removed (including from Scenarios still in use); the retention rule is deliberate. Start and End Scenario show the server's reason when a participant is in the trash.
- Re-issuing links: the dashboard has "New GM link" and "New Join link" buttons and each Roster row has "New Edit link". Each asks for confirmation (the old link stops working at once) and shows the new link once in the same dialog. After a new GM link the page switches its address bar and token to it.
- Nothing is kept in the browser: with a link, the host sets `TSSheet.localSave = false` (a small switch on the sheet, on by default so the standalone sheet is unchanged) and removes the standalone sheet's `terminal-state-sheet` localStorage key, so characters live on the server only.
- A sheet the page cannot show (the sheet treats unknown values in choice fields such as an invented Concept as blank, but an odd file can still fail): in the Join flow the Edit link dialog comes first and the sheet is applied after it; if applying fails a message says so, autosave is not started (the stored import is never overwritten by a blank sheet) and the Edit link keeps working. Opening such a stored character later does the same.
- Conflicts: if the character changed elsewhere since it was loaded, the save is refused (409), the badge shows Conflict and a banner offers Reload latest (discards the local edits, loads the newer version) or Overwrite with mine (resends as an overwrite). Until one is chosen, local edits stay on the sheet and autosave is paused. If the network fails during Overwrite with mine, the banner buttons come back and the badge ("Overwrite failed, click to retry") resends the overwrite.

Export: the sheet's own Save to file button works unchanged in the app (it downloads the sheet state, which is exactly what the app stores, with no revision, id or link), for Edit link and GM-opened characters alike. Its Load from file also works and autosaves. The Roster Export button downloads the same file for any character. `tests/sheet/files.js` checks in headless Chrome that exported files, with or without `_v`, load in the sheet.

## Browser checks

`node tests/e2e/modes.mjs` checks the Edit and Play modes: the toggle (absent without a character, hidden in print), locked and announced fields in Play, tick boxes still saving, Edit unlocking, new characters and the builder in Edit, existing ones and the GM's opened character in Play, nothing remembered between characters, the bar buttons that could wipe a sheet hidden in Play, and the builder and Load from file switching to Edit.

`node tests/e2e/rolls.mjs` checks the dice roller: no Roll buttons, Play-mode click and keyboard roll targets on the 4 attributes and 12 skills (not Drive), no panel in Edit, the dice each click sends (attribute stepped down for a Condition, weapon and ammo from the sheet), every option under Next roll, a push with its outcome as text, the armor, Firewall, ammo and credit checks, the Roll log as text, the GM's free roll, the 3D dice in software WebGL (every face of the D6, D8, D10 and D12 lands on its value, and numerals are one size on all four), no roller on a Join link, and the GM dashboard's Clear roll log button.

`node tests/e2e/party.mjs` checks the GM party view toggle and the Player party panel (Edit link, Join dialog, off message, names shown as text).

`node tests/e2e/recovery.mjs` checks adding and confirming a recovery email, recovering a GM link, a used link, and a site without email set up. A local server stands in for Resend.

`node tests/e2e/create-campaign.mjs` checks the Create a Campaign dialog shown at the bare address: it opens, makes a Campaign, shows the GM and Join links once, can be dismissed to use the sheet on its own, and is skipped when the address carries a link.

`node tests/e2e/review.mjs` (from the repository root, needs Chrome; set `CHROME` to its path elsewhere than macOS) starts `wrangler dev` against a throwaway local D1, drives the host script in headless Chrome and checks the retry badge, failed overwrite, Snapshot view, local storage, odd imports and delete behaviour. It stops the server when done. The sheet itself is checked with `node tests/sheet/run.mjs`.

## Deploying

The database `terminal-state` (region WEUR) already exists and its id is in `wrangler.jsonc`. The Worker is served at https://terminal-state.flying-ant.uk through a custom domain route, so the `flying-ant.uk` zone must be on the same Cloudflare account.

First time on a new account or machine:

```sh
npx wrangler login
npx wrangler d1 create terminal-state      # then put the printed database_id in wrangler.jsonc
```

Releases normally go out through GitHub Actions (`.github/workflows/deploy.yml`). Every run does the typecheck, the Worker tests, the sheet checks and all the browser checks first. Then:

- a pull request from a branch of this repository migrates and deploys **staging**
- a push to `main`, or a manual run of the workflow on `main`, applies the D1 migrations and deploys **production**, with no approval step

### Staging

Staging is the `staging` environment in `wrangler.jsonc`: its own Worker (`terminal-state-staging`), its own D1 database (`terminal-state-staging`) and its own address, https://terminal-state-staging.flying-ant.uk. It shares no data with production. Routes and bindings are spelled out for it on purpose: Wrangler environments inherit `routes`, so leaving them out would point staging at the production address.

There is one staging site, so it shows whichever pull request ran last, and its database keeps the migrations of every pull request that ran there. If an abandoned migration gets in the way, delete the database (`npx wrangler d1 delete terminal-state-staging`), create it again (`npx wrangler d1 create terminal-state-staging --location weur`), and put the new id in `wrangler.jsonc`.

### Setting it up once

1. Create a Cloudflare API token at https://dash.cloudflare.com/profile/api-tokens from the "Edit Cloudflare Workers" template, add Account, D1, Edit, and limit the zone resources to `flying-ant.uk`. If the first run reports a missing permission the error names it.
2. Store it and the account id as repository secrets (the token is prompted for, so it never appears in a shell history or chat):

```sh
gh secret set CLOUDFLARE_API_TOKEN
gh secret set CLOUDFLARE_ACCOUNT_ID --body "<your account id>"
```

### Recovery emails

GM link recovery sends through [Resend](https://resend.com). Until this is done the app works as before and says email is not set up.

1. In Resend, add the domain `terminal-state-mail.flying-ant.uk` and create the DNS records it shows in Cloudflare. Leave click and open tracking off: click tracking would send the one-time links through Resend's servers. To use another domain, change `EMAIL_FROM` in `wrangler.jsonc` (it is there twice, for production and staging).
2. Create a Resend API key with sending access only, limited to that domain.
3. Store it as a secret, from `app/`. Deploys keep it.

```sh
npx wrangler secret put RESEND_API_KEY --env staging
npx wrangler secret put RESEND_API_KEY --env=""
```

A manual release still works, apply new migrations first, then deploy:

```sh
npx wrangler d1 migrations apply terminal-state --remote
npm run deploy
```

The same for staging: `npx wrangler d1 migrations apply terminal-state-staging --remote --env staging`, then `npm run deploy:staging`.

`npx wrangler deploy --env="" --dry-run --outdir dist` shows what would be uploaded (the Worker, the one HTML file and the files in `public/`).


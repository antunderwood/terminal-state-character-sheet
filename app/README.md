# Campaign app

A Cloudflare Worker with a D1 database. It serves `../terminal-state-character-sheet.html` (imported as a text module, nothing else from the repository root is bundled) with a host script injected before `</body>`, and stores Campaigns and their links. The standalone sheet is unchanged. See `../docs/adr/`.

Served at https://terminal-state.flying-ant.uk (custom domain route in `wrangler.jsonc`).

## Edit and Play modes

The host script adds an Edit | Play toggle to the sheet for Edit links and the GM's opened character. Play locks every `data-k` field that is not a tick box or toggle (the `tg` class): inputs become read-only with `aria-readonly`, selects disabled with `aria-disabled`. A MutationObserver re-applies the lock if the sheet re-renders fields, and values the sheet sets by script (builder, auto-fill, `TSSheet.apply`) still go through. The choice is kept in local storage under `ts-host-mode` only. In Play mode only (and only where the roller exists: Edit links and the GM's opened character) each attribute's die row and each of the 12 skill rows becomes a roll target (`data-ts-roll`, `role=button`, `tabindex=0`, pointer cursor, focus outline) that rolls at once in the dice panel, and so do the armor, Firewall, ammo and credit boxes; a delegated capture-phase click handler on the document lets clicks on locked inputs through (their pointer events are off, so the row gets them), and Enter or Space activate a focused target. The Condition tick box in an attribute row keeps its own click. Edit mode has no targets and no Roll buttons. The standalone sheet is unchanged.

The sheet's Condensed view (ADR 0007) rolls in Play mode too: its rows carry `data-r`, which the host turns into roll targets. Edit shows the full sheet, and Play goes back to the view chosen on this device, or, with none chosen, to the Condensed view at phone widths (760px and under). The builder's last button, Ready to play, goes to Play (`TSSheet.onBuilt`). New session and New scenario work in Play and ask first.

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

Creating a Campaign needs a signed-in, listed address. Put `RESEND_API_KEY` (a real key, as the sign-in link comes by email) and `REFEREE_EMAILS` in `app/.dev.vars`, then sign in on the start page. The browser checks need neither: they sign in a made-up Referee in their own database.

## API

JSON over HTTP. Tokens are sent in the `x-link-token` header, never in the URL.

| Request | Result |
|---|---|
| `POST /api/campaigns` signed in, body `{"name": "..."}` | 201 `{id, name, gmLink, joinLink}`; 401 signed out, 403 for an address in neither `REFEREE_EMAILS` nor `SOLO_EMAILS`; links look like `<origin>/#gm=<token>` and `<origin>/#join=<token>` |
| `GET /api/campaign` with a GM token | 200 `{id, name, partyView, joinLink}` (`partyView` is false until the GM switches it on; `joinLink` is null for a Campaign made before migration 0011, until its Join link is next opened or replaced) |
| `PUT /api/campaign/party-view` with a GM token, body `{"on": true}` or `false` | 200 `{partyView}`; 403 for a Join or Edit token, 400 for a body without a boolean |
| `GET /api/party` with a Join or Edit token | 200 `{characters: [{name, concept, profession, humanityType, mine}]}` for the live characters of that Campaign, `mine` true only for the caller's own character (Edit token); 403 `The GM has not shared the party` while the party view is off, and 403 for a GM token. Never returns sheet data, vitals, Rep, Cred or times |
| `GET /api/join` with a Join token | 200 `{id, name, partyView}` of the Campaign |
| `POST /api/join` with a Join token | 201 `{id, editLink}`; creates a character in that Campaign: blank, or the body `{"sheet": {...}}` imports a sheet JSON file (validated and size capped like a save, summary columns computed, a file without `_v` is fine; 400 for a sheet that fails the shape check below, 413 over 1,000,000 characters, nothing created on error). The link (`<origin>/#edit=<token>`) is returned this once; only its hash is stored |
| `GET /api/characters` signed in | 200 `{email, characters: [{id, name, concept, profession, campaignId, campaign, kind}]}`: every live character in the Campaigns and adventures saved to that address, or on its shelf (`kind` is `campaign`, `solo` or `shelf`). Signed out, `email` is null and the list empty |
| `POST /api/characters` signed in, body empty or `{"sheet": {...}}` | 201 `{id}`; adds a character to the person's shelf, outside any Campaign (ADR 0010). 401 signed out |
| `DELETE /api/characters/<id>` or `POST /api/characters/<id>/restore` signed in | 204; removes a character from the shelf, or puts it back within 30 days. 404 for any other character |
| any Edit link endpoint, signed in, with `x-character: <id>` and no token | as with that character's Edit token, if it is on the person's shelf; otherwise 401 |
| `POST /api/join`, `/api/roster/characters` or `/api/solo/crew`, signed in, body `{"from": "<id>"}` | as with `{"sheet": ...}`, with a copy of that character's stored sheet. The id must be on the list above, otherwise 404 and nothing is created (ADR 0009) |
| `GET /api/character` with an Edit token | 200 `{sheet, rev, id, campaign}` for that token's own character; `campaign` is as in `GET /api/join` |
| `PUT /api/character` with an Edit token, body `{"sheet": {...}, "baseRev": <rev>}` or `{"sheet": {...}, "overwrite": true}` | 200 `{rev}`; replaces the sheet and increments `rev`. With `baseRev`, the save only happens if that is still the current revision, otherwise 409 `{error, rev}` with the current revision and nothing written (one atomic UPDATE). `overwrite: true` saves on top of whatever is current. One of the two is required (else 400). Sheets over 1,000,000 characters get 413, a sheet that fails the shape check gets 400 |
| `GET /api/roster` with a GM token | 200 `{characters: [{id, name, concept, profession, humanityType, socialStatus, health, resolve, firewall, rep, cred, updatedAt, healthMax, resolveMax, firewallMax, style, conditions}]}` (`conditions` lists the attributes that have theirs), one per character of that Campaign, oldest first. Read from summary columns only; a value the sheet does not have is `null` |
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
| `GET /api/table` with a GM token | 200 `{edge, sessionAt, debriefedAt, card, meters: {surveillance, survival} or null, characters, rolls}` for the Table tab (docs/adr/0017). `characters` as in `GET /api/roster`; `rolls` are the newest 20 since the session started. Join and Edit tokens are 403 on every table endpoint |
| `PATCH /api/table` with a GM token, body `{edge?, surveillance?, survival?, meters?}` | 200 with the new `{edge, sessionAt, debriefedAt, meters}`. The numbers are added, not set (Edge stays within 0 to 99, meters within 0 to 12); `meters` true or false turns the Game Meters on or off |
| `POST /api/table/session` with a GM token | 200, the same shape: Edge is 0 and the session starts now. The page resets the sheets itself |
| `POST /api/table/encounter` with a GM token, body `{place, free?}` | 200 with the table's state, whose `card` is a random encounter card from the deck for `place` (`terminals`, `stations`, `net`, `zones`), none twice in a session. Costs 1 Edge unless `free` is true; 409 without it. Moves the Game Meters by what the card prints, if they are on |
| `POST /api/table/downtime` or `DELETE /api/table/card` with a GM token | 200, the same shape: `card` is a Downtime Event, or null |
| `GET /api/table/debrief` with a GM token | 200 `{ap: [text], rep: [{text, change}]}`, the core book's debrief questions (p.274) |
| `POST /api/table/debrief` with a GM token, body `{members: [{id, ap: [rows], rep: [rows]}], last}` | 200 with the table's state and `members: [{id, name, ap, rep}]`, the sums now added to those sheets, whose `rev` goes up. Edge is 0. `last` is the `debriefedAt` the page last saw; 409 if there has been a debrief since, so that two pages cannot give the same AP twice |
| `POST /api/style` with an Edit or GM token, body `{style, characterId?}` | 204; `style` (1 to 3) spent on something that is not a roll, such as a talent, is added to the Referee's Edge. The page takes it off the sheet. A GM token names the character. 403 for a Join link or a solo character |
| `POST /api/rolls` with an Edit or GM token, body `{label, dice, modifier, characterId?, accuracyDie?, datalinkDie?, helpers?, passive?, fabricantLowSkill?, attribute?, gear?, reliabilityDie?, attack?, ammoDie?, styleSpent?, check?, pushes?, pride?, hidden?}` | 201 `{id, npc, hidden, roller, label, request: {dice, modifier, accuracyDie?, datalinkDie?, helpers?, passive?, attribute?, gear?, reliabilityDie?, attack?, ammoDie?, styleSpent?, check?}, result, createdAt}` and the roll is added to the Campaign's roll log. `label` is a string of up to 100 characters, `dice` is up to two sizes from 6, 8, 10, 12 (the base dice as the sheet shows them, the attribute die already stepped down for its Condition, none when it is below D6), `modifier` a whole number from -6 to 6 (Steps). The Worker rolls with a cryptographic source. `accuracyDie` and `datalinkDie` are one size each; `helpers` is up to three skill-die sizes (a fourth is 400); `passive` is a boolean; `fabricantLowSkill` marks a Fabricant's skill below D8, which cannot be pushed; `attribute` (`body`, `flex`, `tech`, `cool`), `gear` (boolean) and `reliabilityDie` (6, 8, 10, 12) are stored in `request` and only matter to a push; absent extras are not stored. `result` is `{dice: [{size, value, kind}], zeroDice, successes, success, mishap, extraMishap, passive, style}`: base dice after stepping, highest first (`kind` "base", the only dice a Step modifier changes), then accuracy, datalink and helper dice (kinds "accuracy", "datalink", "helper", "pride"); 6 or higher is one success, 10 or higher on a D10 or D12 is two, and all dice add up; a 1 on every base die is a `mishap`, a 1 on an accuracy, datalink or helper die only sets `extraMishap`; `passive` echoes the request flag (a passive roll cannot be pushed); `style` is the surplus step-ups beyond two D12s; with no dice left 2D6 is rolled and both must succeed (`zeroDice`, one success). An Edit token rolls only as its own character (403 for another `characterId`). A GM token rolls as any live character of its Campaign via `characterId` (404 otherwise) or, without one, as `GM` (a free roll: dice entered by hand, `label` required, possibly no dice at all). An Edit token without a `characterId` rolls as its own character, never free. A Join token is 403. 400 for a bad body, 413 over 4096 characters. `attack` is how a weapon is used (`normal`, `rare`, `quick`, `burst`, `called`, `auto`, `follow`) and sets the number of accuracy dice; `ammoDie` is rolled after a burst, and in place of accuracy by `follow` (400 without it); `styleSpent` (whole successes) stops a push; `check` (`armor`, `firewall`, `ammo`, `credit`) rolls only `dice`, two of one size or 1 to 20 D6 for Firewall, with no Steps, and cannot be pushed; `pushes: 2` allows a second push (core p.69); `pride` adds a D12, and refuses `styleSpent` and a push (core p.31). Never returns sheet data |
| `POST /api/rolls/:id/push` with the roll's own Edit token or a GM token of its Campaign (for a roll with no character it costs 2 Edge, or 409) | 200 with the same entry shape and `result.push` set: `{before, after, successes, success, anyOne, noIllEffect, surplusSuccesses, condition, styleGained, fumble, jam, reliability}`. Re-rolls all but the weapon and datalink dice; all dice count in `after`. `condition` is `physical` (BODY, FLEX), `mental` (TECH, COOL) or null (success, or no stored `attribute`); `styleGained` is 1 on a failed push; `fumble` is a 1 on any die but a helper's after the push, `jam` the same with `gear`; a failed push with `gear` and a `reliabilityDie` rolls it into `reliability: {die, value, drops}` (`drops` on a 1); `glitch: {bonus}` is there only for a 1 after pushing a roll with a `datalinkDie`. The original `result` fields are kept and the sheet is never changed. 409 with `error` after a mishap, on a passive roll (`request.passive`), a Fabricant's skill below D8, a full-auto attack, a check, a roll with `styleSpent`, or a second push (a third with `pushes: 2`; the first is then kept as `result.firstPush`). 403 for a Join token or another character's roll on an Edit token, 404 for an unknown roll or another Campaign's |
| `POST /api/rolls/:id/show` with a GM token | 204; a roll made with `hidden: true`, which only a GM token without `characterId` can make, is now in the players' roll log. Until then only a GM token is told of it |
| `GET /solo` | The solo page (`src/solo-page.html`). With no link it creates an adventure for a signed-in address on the solo list, and otherwise offers sign-in; `#adventure=<token>` opens one, `#id=<id>` one saved to the signed-in email, and `#view=<token>` shows one to read only. It holds no rulebook table text |
| `POST /api/solo` body `{name}` | 201 `{name, link}`; the adventure's secret link, returned this once. Also saves it to the signed-in email. 401 when signed out, 403 for an address not in the secret `SOLO_EMAILS`, 400 without a name |
| `GET /api/solo` with an adventure token in `x-link-token` | 200 `{id, name, surveillance, survival, openEventId, seq, edge, spendDue, crew, events, notes, items, job, sectors}`: the last 2000 events, oldest first, every note `{afterSeq, content, rev}`, the Threads and Cast, and the core book's sectors with their starting meters. 401 for any other kind of token |
| `POST /api/solo/queries` with an adventure token, body `{question, confidence, meter, typed?, stranger?, changed?, check?, by?, styled?}` | 201 `{event, surveillance, survival, openEventId, edge, spendDue, crew?}`. `confidence` is `very-unlikely` to `near-certain`, `meter` is `surveillance`, `survival` or `higher`, `typed` holds dice rolled by hand. A NO that can be pushed stays open and its twist waits. `stranger` lowers the die one Step at surveillance 4 or more. 409 while an answer is open, or with `repeated: true` for a question already asked, unless `changed` is true. `check` marks the scene's Check, which may repeat a question; 409 when there is no scene or it has had one. `by` is the crew member who asks. `styled` spends 1 of their Style for a die one step up and no push, and adds 1 Edge (400 above Near Certain, 409 with no Style). 409 while `spendDue` |
| `POST /api/solo/queries/<id>/push` (body `{typed?}`) or `/accept` with an adventure token | 201 as above. 409 unless that answer is open |
| `PUT /api/solo/meters` with an adventure token, body `{surveillance?, survival?}` or `{sector}` | 201 as above; whole numbers from 0 to 12, or a sector number from 0 to 16, which sets both to the levels printed in the core book |
| `PUT /api/solo/edge` with an adventure token, body `{edge}` | 201 as above; system Edge by hand, 0 to 99 |
| `POST /api/solo/spends` with an adventure token, body `{context, place?, sentience?, typed?}` | 201 as above; what an armed system (3 Edge or more) buys. `context` is `sprawl`, `combat` or `system`, which needs the AI's `sentience` now, 0 to 5. An encounter draws a card for `place`, `terminals` (the default), `stations`, `net` or `zones`, and always `net` for `system`, skips the cards already met until all 13 have come up, and moves the meters as printed. 409 unless `spendDue`, which is set after a scene's Check, unless the Check itself fired a twist, and after any later twist |
| `POST /api/solo/crew` with an adventure token, body empty or `{sheet}` | 201 `{id, crew}`; adds a blank or saved character, up to 20 |
| `DELETE /api/solo/crew/<id>` or `POST /api/solo/crew/<id>/restore` with an adventure token | 200 `{crew}`; a removed character can be put back for 30 days |
| `POST /api/solo/jobs` with an adventure token, body `{typed?}` | 201 as above, plus `job`: a job offer (PROXIE p.14). `typed` is client, ask, target (2D6), location (2D6), payout. Or `{own: {ask, client?, sector?, payout?}}`, the player's own job in words, with a sector number for its place; an ask over 60 characters gets a short name for headlines and Threads. Its offer has `own` true and no `target`. 409 while an offer stands or a job is on |
| `POST /api/solo/jobs/<id>/<verb>` with an adventure token | `target` rolls a rolled job's target again, once. `take`, body `{typed?, meters?}`, rolls the Lie, adds the client and the open questions to the lists, and with `meters` true sets the meters from the sector. `decline`, `surface` (the Lie comes out) and `finish`. 201 with `job` and any new `items`, 409 out of turn. The Markdown leaves the Lie out until it surfaces |
| `POST /api/solo/jobs/<id>/debrief` with an adventure token, body `{members: [{id?, ap, rep}]}` | 201 as above; the questions answered yes after a finished job, by their place in the list, for each character. It writes the AP and Rep totals to the story, with each character's id for the link to their sheet, and adds them to those sheets (Rep never below 0; no Rep where the sheet has none). It answers with `crew` too |
| `POST /api/solo/doctrines` with an adventure token, body `{from, name?, typed?, prefers?, breaks?, never?}` | 201 as above; how an enemy fights. `from` is a table, `street`, `corporate`, `mesh`, `sprawl` or `nor`, or a printed profile, `corpsec`, `security`, `gangers`, `grell` or `drones`, or `own`, with the player's own `prefers`, `breaks` and `never` |
| `POST /api/solo/downtimes` with an adventure token, body `{typed?}` | 201 as above; a core Downtime Event. 409 outside an open downtime scene |
| `POST /api/solo/aids` with an adventure token, body `{kind: "secret", text}` or `{kind: "track", name, low, high}` | 201 `{aid}`; what a printed scenario asks the player to keep, up to 50. A held secret is never in the Markdown |
| `PATCH /api/solo/aids/<id>` body `{text}`, or `{at?, notes?}` for a track, or `DELETE /api/solo/aids/<id>`, with an adventure token | 200 `{aid}`, or 201 as above plus `aid` when a track moved. `notes` holds the changed notes by step |
| `POST /api/solo/aids/<id>/surface` with an adventure token | 201 as above, plus `aid`; tells the secret in the story. 409 once it is out |
| `POST /api/solo/tables` with an adventure token, body `{name, die, typed?}` | 201 as above; a roll on a scenario's own table. `die` is `d6`, `d8`, `d10`, `d12`, `2d6`, `2d10` or `d66` |
| `POST /api/solo/crew/<id>/style` with an adventure token | 201 as above; spends 1 Style from that sheet, for 1 Edge. 409 with none left |
| any Edit link endpoint with an adventure token and `x-character: <id>` | as with that character's Edit token, if they are in that adventure's crew; otherwise 401. Rolls and pushes are also told in the Journal (ADR 0006) |
| `POST /api/solo/keywords` (body `{question, changed?}`) or `/api/solo/keywords/<id>/again` with an adventure token | 201 as above. 409 for a second repeat, or for a question already searched |
| `POST /api/solo/scenes` with an adventure token, body `{title, downtime?}` | 201 as above; starts the next scene. `downtime` marks a rest between jobs. 409 while an answer is open, or for downtime during a job |
| `POST /api/solo/closes` with an adventure token, body `{triggers: [{meter, row, change}]}` | 201 as above; closes the scene, and moves the meters by the listed triggers (core p.258 and 259). At most one may lower a meter. A downtime scene also empties the system Edge once the job is finished |
| `PUT /api/solo/notes` with an adventure token, body `{afterSeq, content, rev}` | 200 `{afterSeq, rev}`; the note after event number `afterSeq` (0 is before the first). `content` is the editor's JSON, up to 100,000 characters (413 over). `rev` is the revision it was written from, 0 for a new note: 409 with `current` if that is no longer the latest |
| `POST /api/solo/items` body `{list, text, attitude?, location?}`, `PATCH /api/solo/items/<id>` body `{text?, attitude?, location?, done?}` or `DELETE /api/solo/items/<id>` with an adventure token | 201, 200 or 200; `list` is `thread` or `cast`. For the Cast, `text` is the name; Threads have no attitude or location |
| `POST /api/solo/removing` with an adventure token, body `{id}` of an event or `{note}`, the number of the event the writing follows | 200 `{says, back}`: what removing it would do, in words, and the numbers that could go back, `{level: {from, to}}`. Changes nothing. An answer goes with its question, and a scene with everything in it. 404 once it is gone (ADR 0013) |
| `POST /api/solo/removals` with an adventure token, body as above plus `{putBack?}` | 200 `{id}`; takes it out of the story, and with `putBack` true sets those numbers back. `GET /api/solo` then has it in `removed`, and its events as `{kind: "removed", data: {}}`, which keep the place of what was written after them |
| `POST /api/solo/removals/<id>/restore` with an adventure token | 200 `{kept}`; puts it back. `kept` names the numbers left alone because they had moved since. 409 if it is an answer still waiting and another one is too |
| `POST /api/solo/reroll` with an adventure token, body `{style?, typed?}` | 201 as above; takes the newest roll back with everything it changed and makes it again (ADR 0014). Style spent on it is spent again only with `style` true. `GET /api/solo` and every 201 have `reroll`: null, or `{seq, says, style, sizes, plainSizes}`, what would go back, in words, and the dice for `typed` with the Style and without. 409 if anything came after the roll |
| `POST /api/rolls/<id>/reroll` for a character in an adventure's crew, body `{style?}` | 200 as for a push, plus `systemEdge` if Style was spent; the same for a roll made on a sheet, changed in place. A pushed roll has only its last push made again. The page puts the sheet's Style and Conditions back. 409 as above, 403 in a group Campaign |
| `GET /api/solo/markdown` with an adventure token | 200 `{markdown}`: the whole story, with every event |
| `GET /api/rolls` with a Join, Edit or GM token | 200 `{rolls: [{id, roller, label, request, result, createdAt}]}`, that Campaign only, newest first, at most 50 |
| `DELETE /api/rolls` with a GM token | 204, and every roll of that Campaign is deleted (other Campaigns are untouched). Join and Edit tokens are 403. The GM dashboard's "Clear roll log" button calls it after a confirmation. The daily scheduled job also deletes rolls older than 30 days (`purgeRolls` in `src/rolls.ts`, alongside `purgeTrash`); rolls hold no foreign key to characters, so purging the trash leaves nothing behind |
| `POST /api/reissue/gm` with a GM token | 200 `{gmLink}`; the new GM link, returned this once. The old GM token stops working immediately (the stored hash is replaced in one UPDATE, never both) |
| `POST /api/reissue/join` with a GM token | 200 `{joinLink}`; same, for the Campaign's Join link. Existing characters are unaffected |
| `POST /api/roster/characters/<id>/reissue` with a GM token | 200 `{editLink}`; same, for that one character's Edit link. No other character or link changes. An id in another Campaign (or unknown) gets 404 |
| `POST /api/sign-in/email` body `{"email": "..."}` | 202 `{ok: true}`, and a sign-in link is emailed. With a GM or adventure token, signing in also saves that Campaign or adventure (401 for any other token). 400 for a bad address, 429 after three an hour to one address, 502 if the email could not be sent, 503 without a Resend key. Past the daily limit: 202, and nothing is sent |
| `POST /api/sign-in` with an emailed token in `x-link-token` | 200 `{email}` and the session cookie. Works once, within 15 minutes; otherwise 401 |
| `PUT /api/solo/share` with an adventure token, body `{on}` | 200 `{viewLink}`; makes the view-only link, or keeps the one there is. `on: false` ends it, answers null, and the next one is different. `GET /api/solo` gives it too |
| `GET /api/solo/view` with a view-only token in `x-link-token` | 200 `{name, surveillance, survival, edge, crew, job, tracks, events, notes, items}`: the story to read, without the job's lie or any secret still held, and without ids or sheets of the crew. The only thing that token opens (ADR 0008) |
| `PUT /api/solo/stop` with an adventure token, body `{text}` | 200 `{stopLine, stopSeq}`: the line left for next time, up to 300 characters, and the newest event then. Empty takes it away |
| `GET /api/solo/backup` with an adventure token | 200, the whole adventure as JSON, what is held back and the crew's sheets included |
| `POST /api/solo/restore` body: a backup | 201 `{name, link}`; a separate copy as a new adventure, for whoever may `POST /api/solo`. 400 for any other file, 413 over 5,000,000 characters |
| `GET /api/session` | 200 `{available, email, solo, referee, saved: [{id, name, kind: "campaign" or "solo", createdAt}]}`, newest first; `email` is null when signed out. `solo` says whether that address can start solo adventures, `referee` whether it can create Campaigns. `available` is false without a Resend key |
| `DELETE /api/session` | 204; signs this browser out |
| `PUT /api/campaign/name` with a GM token or signed in with `x-campaign`, and `PUT /api/solo/name` with an adventure token or the same, body `{"name": "..."}` | 200 `{name}`; 400 unless it is 1 to 100 characters |
| `POST /api/characters/<id>/place` signed in, body `{"to": "<campaign id>", "move": false}` | 201 `{id}`; copies one of the person's characters to a Campaign or adventure saved to their address, or with `"to": "shelf"` outside any. With `"move": true` the original goes to the trash (ADR 0012). 404 if either end is not theirs, 400 if it is already there, 409 for a full crew |
| `GET`, `PUT` or `DELETE /api/saved` with a GM or adventure token, or signed in with `x-campaign` | 200 `{available, email, savedTo, mine}`: who is signed in, and the address this is saved to, masked. `PUT` saves it to the signed-in address and `DELETE` stops saving it; both are 401 signed out and 409 if it is saved to another address |
| `PUT /api/saved/<id>` signed in, body `{"state": "active"}`, `"archived"` or `"deleted"` | 204; archives, deletes or puts back a Campaign or adventure saved to that address, otherwise 404. A deleted one answers 401 to every link, as an unknown token does, until it is put back (ADR 0011). `GET /api/session` lists each with `archivedAt`, `deletedAt` and its number of `characters` |
| any GM or solo endpoint, signed in, with `x-campaign: <id>` and no token | as with that Campaign's GM token or that adventure's token, if it is saved to the signed-in address; otherwise 401. `POST /api/campaigns` and `POST /api/solo` save what they create |
| the two GM character endpoints for an id in another Campaign (or unknown) | 404 |
| `DELETE` on any other path | 404, whatever the token |
| any of the above with a missing or unknown token | 401 |
| any of the above with a token of the wrong kind (an Edit token only works on the two character endpoints, a GM token only on the Campaign and Roster endpoints) | 403 |
| `GET /` | the sheet with the host script injected |

Migration `0004_scenarios.sql` adds `scenario` and `scenario_participant`. Both carry `campaign_id` and use composite foreign keys, so a participant row can only join a Scenario to a character of the same Campaign. Scenarios list by `created_at`, then insertion order.

Migration `0005_snapshots.sql` adds `scenario.status` (`not_started`, `running`, `ended`; with `started_at` and `ended_at`) and the `scenario_snapshot` table: one row per participant and kind (unique), holding the sheet JSON, schema version, the revision it was taken at, and when. Composite foreign keys tie each row to a Scenario and a character of the same Campaign. Nothing updates a Snapshot row, and the purge in `src/trash.ts` deletes them before their Scenario or character.

Migration `0006_trash.sql` adds `deleted_at` to `character` and `scenario` (NULL means live). A daily cron (`17 3 * * *` in `wrangler.jsonc`) runs the Worker's `scheduled` handler, which deletes everything deleted more than 30 days before the cron's scheduled time, plus the rows that reference it (Scenario participants; a purged character's Edit link goes with its row). `purgeTrash(env, now, retentionMs)` in `src/trash.ts` takes the clock and the window as arguments. Editing a Scenario's participants while a character is in the trash keeps that character's place, so a restore brings it back.

Sheet shape check (imports and saves): every value is a string, boolean or number, except `_ov` (a list of strings), `_b` (a plain object) and `_sketch` (a string); a present `_v` is a positive integer. Anything else is 400 and nothing is created or saved. Numbers are accepted (the Roster shows them as text); the sheet itself treats a value it does not recognise in a choice field as blank.

Migration `0009_sign_in.sql` adds `saved_campaign` (the one address a Campaign or adventure is saved to), `sign_in_token` and `session` (hashed, expiring) and `sign_in_send` (what was sent, for the limits). The daily cron purges what has expired and send records older than a day. See ADR 0004.

Migration `0017_shelf.sql` adds `shelf`, the campaign row that holds an address's characters outside any Campaign. See ADR 0010.

Migration `0018_archive_and_delete.sql` adds `saved_campaign.archived_at` and `campaign.deleted_at`. The daily purge removes a Campaign or adventure deleted over 30 days ago with everything in it; a new table that refers to a Campaign must be added to the list in `src/trash.ts`, and a test fails if it is not. See ADR 0011.

A Character record (migration `0002_character.sql`) keeps the sheet JSON as TEXT, its schema version (the sheet's `_v`), `rev`, and created and updated times. `rev` is the revision: saves state which one they are based on and a stale save is rejected (see the API table).

Migration `0003_roster_columns.sql` adds summary columns (name, concept, profession, humanity type, social status, health, resolve, firewall, rep, cred) that the Worker recomputes from the sheet on every save (`src/roster.ts`), in the same statement as the save, so the Roster never parses sheet JSON. Health, Resolve and Firewall are the maximum minus the ticked damage boxes within the maximum. There is no backfill (nothing was deployed before the columns existed): a character saved before them, only possible in a dev database, shows blank summary values until its next save.

In the browser the host script exposes `window.TSHost` (`link`, `api(path, init)`, `setStatus(text)`) next to the sheet's `window.TSSheet`, and drives the links:

- No link in the address: opens the start page (`src/account-script.ts`), with sign-in, Your campaigns (what is saved to the signed-in email, solo adventures included) and Your characters, Create a Campaign, Play solo and Use the sheet on its own. Create a Campaign shows the GM link and the Join link, with Copy buttons, and "Open the GM dashboard" switches to the GM link. The Join link stays on the dashboard; the GM link is not shown again. The badge bottom right leads back from the plain sheet.
- `#signin=<token>`: from an email. A button signs in, then the start page opens. The sheet saved in this browser is left alone.
- `#mine=<id>`: a character on the signed-in person's shelf, with Back to start page in place of a link. `&build`, as New character on the start page adds, starts the builder.
- `#campaign=<id>`: the GM dashboard for someone signed in, opened from the start page. Without a session it goes back there. With `&character=<id>` it opens that character first.
- Import from my characters (GM dashboard, Join dialog when signed in with characters elsewhere, and the solo page's Crew panel): lists the characters in the person's other Campaigns and adventures and copies the chosen one here.
- `#join=<token>`: checks the link, then names the Campaign and offers any character already made for it on this device ("Continue as"), Build a new character or Import a sheet file (the file goes up in the same request as the join), creates it, shows the Edit link (with a warning and a copy button), switches the address bar to `#edit=<token>`, then starts the character builder. An imported character skips the builder.
- A link the server refuses, or one damaged on the way, opens a dialog that says what to do. Punctuation that a chat app adds after a link is ignored.
- The bar along the bottom (`#ts-bar`) holds the host's buttons: Roll log, My link (shows the Edit link again), Party (only while the GM shares the party), NPC roll (the Referee's dice for anything without a sheet: hidden from players unless shown, and without Style), the Edit | Play toggle and the badge. On a phone they fill the width, in as few rows as fit. A solo character's way back, Back to journal, comes first in the bar at the top instead, and in the bottom bar while the builder covers that on a phone.
- A sheet keeps itself (ADR 0016): a roll unticks the Style it spends, and a mishap or failed push ticks the Condition and the Style gained (`applyToSheet`). After a mishap with an item the player chooses, so nothing is ticked. The Worker takes the Game Meters' Steps off the roll and stores them as `request.pressure`, solo or in a Campaign whose Referee uses them. A character's `styleSpent` adds as much to the Campaign's Edge, and so does Style spent on a talent with the button in the dice panel (a group's sheets only: solo has it in the Crew panel). A Referee's roll marks only the sheet it was made on, never one that is open while they push another roll from the log or roll for an NPC. The dice panel offers no more Style than the sheet has ticked.
- `#edit=<token>`: loads the character into the sheet and autosaves about 800 ms after each change. The badge bottom right shows Saved, Saving or Save failed (click it to retry). A character that fails to load is never overwritten: the badge then reads "click to retry" and clicking it loads again, it never saves a sheet that was not loaded for that character.
- `#gm=<token>`: shows the Referee dashboard over the sheet, in two tabs. Table, where it opens once there are characters, has Start session, End session (the debrief), Edge, the optional Game Meters, a card for each character, Rolls as they are made, encounter cards and Downtime Events, and Scenarios, brought up to date every 3 seconds (docs/adr/0017). Setup has the Join link with a copy button, the trash, links and the Roster (name, Concept / Profession, Humanity type, Social status, current Health, Resolve and Firewall, Rep, Cred, last saved), an Add character button (shows the new Edit link once) and an Open button per character. An opened character is edited and autosaved like an Edit link character, through the GM endpoint, with the same badge and conflict banner. Back to Roster clears the sheet, so nothing of an opened character stays on it or autosaves. "Back to Roster" appears top left and waits for pending saves, then reloads the Roster. An Import from a file button next to Add character creates a character from a sheet file (the new Edit link is shown once), and each Roster row has an Export button that downloads that character's sheet.
- Scenarios (Referee dashboard, Table tab): a list in creation order with the number of participants, a name box to create one, and an editor for name, notes and one tick box per Roster character, saved with an explicit Save button.
- Scenario lifecycle and Snapshots (Scenario editor): Start Scenario and End Scenario buttons (each asks for confirmation and saves the form first; participant tick boxes are disabled once started), and under the form, per participant, their start and end Snapshots with View and Restore. View loads the Snapshot into the sheet with every input disabled, edits swallowed and no autosave, under a banner with Back to Scenario. Restore asks for confirmation, replaces the live character and refreshes the Roster.
- Trash (Referee dashboard, Setup tab): each Roster row has Delete, and the Scenario editor has Delete Scenario, both after a confirmation. The Trash section lists deleted characters and Scenarios with the days left and a Restore button. The character Delete confirmation and each character row in the Trash say that after 30 days the character and its Snapshots are permanently removed (including from Scenarios still in use); the retention rule is deliberate. Start and End Scenario show the server's reason when a participant is in the trash.
- Re-issuing links: the dashboard has "Replace Referee link" and "Replace Join link" buttons under Links and log and each Roster row has "New Edit link". Each asks for confirmation (the old link stops working at once) and shows the new link in the same dialog (the Join link then stays on the dashboard). After a new GM link the page switches its address bar and token to it.
- No sheet is kept in the browser: with a link, the host sets `TSSheet.localSave = false` (a small switch on the sheet, on by default so the standalone sheet is unchanged) and removes the standalone sheet's `terminal-state-sheet` localStorage key, so characters live on the server only. The Edit links opened on a device are kept, with the character's and Campaign's name (`src/recent-script.ts`, ADR 0003).
- A sheet the page cannot show (the sheet treats unknown values in choice fields such as an invented Concept as blank, but an odd file can still fail): in the Join flow the Edit link dialog comes first and the sheet is applied after it; if applying fails a message says so, autosave is not started (the stored import is never overwritten by a blank sheet) and the Edit link keeps working. Opening such a stored character later does the same.
- Start session on the Referee's dashboard does what New session does on a sheet, for every character. It loads each into the hidden sheet, presses New session there and saves only the Style, Credit check and Pride boxes, reading a sheet again if its player saved meanwhile.
- Two people on one character: in Play mode, with nothing unsaved, an open sheet takes changes made elsewhere every 30 seconds and when its tab is opened again.
- Conflicts: if the character changed elsewhere since it was loaded, the save is refused (409), the badge shows Conflict and a banner offers Reload latest (discards the local edits, loads the newer version) or Overwrite with mine (resends as an overwrite). Until one is chosen, local edits stay on the sheet and autosave is paused. If the network fails during Overwrite with mine, the banner buttons come back and the badge ("Overwrite failed, click to retry") resends the overwrite.

The sheet's top bar keeps the view switch, Spend AP and New session in sight. More opens the rest (class `mi` in the sheet's HTML).

Export: the sheet's own Save to file button, under More, works unchanged in the app (it downloads the sheet state, which is exactly what the app stores, with no revision, id or link), for Edit link and GM-opened characters alike. Its Load from file also works and autosaves. The Roster Export button downloads the same file for any character. `tests/sheet/files.js` checks in headless Chrome that exported files, with or without `_v`, load in the sheet.

## Browser checks

`node tests/e2e/modes.mjs` checks the Edit and Play modes: the toggle (absent without a character, hidden in print), locked and announced fields in Play, tick boxes still saving, Edit unlocking, new characters and the builder in Edit, existing ones and the GM's opened character in Play, nothing remembered between characters, the bar buttons that could wipe a sheet hidden in Play, the builder and Load from file switching to Edit, the Condensed view's rolls, saves and mode switches, New session in Play, the Referee's Start session, the builder's Ready to play, and the view a phone opens in.

`node tests/e2e/rolls.mjs` checks the dice roller: no Roll buttons, Play-mode click and keyboard roll targets on the 4 attributes and 13 skills, no panel in Edit, the dice each click sends (attribute stepped down for a Condition, weapon and ammo from the sheet), Style in view without unfolding anything and never above what the sheet has left, every option under Next roll, a push with its outcome as text, Style and Conditions marked on the sheet the roll was made on and no other, the armor, Firewall, ammo and credit checks, the Roll log as text, the GM's free roll, the 3D dice in software WebGL (every face of the D6, D8, D10 and D12 lands on its value, and numerals are one size on all four), no roller on a Join link, and the GM dashboard's Clear roll log button.

`node tests/e2e/party.mjs` checks the GM party view toggle and the Player party panel (Edit link, Join dialog, no button while it is off, names shown as text).

`node tests/e2e/table.mjs` checks the Referee's Table tab: a player's roll, Style and Edge arriving by themselves, the meters, the tabs and the phone layout.

`node tests/e2e/join.mjs` checks sharing and joining: the Join link and new Players on the dashboard, a Player's first and later visits, links that do not work, changes reaching an open sheet, and the phone layout.

`node tests/e2e/test-points.mjs` checks the test points as on staging: the list, one press to a finished job and to a waiting NO, and the character whose first roll fails.

`node tests/e2e/sign-in.mjs` checks the start page, signing in and out, a used link, saving and opening Campaigns and adventures, listing characters and importing them between a group and a solo adventure, making one on the start page, copying and moving one from there, changing names, archiving and deleting, replacing a lost GM link, and a site without email set up. A local server stands in for Resend.

`node tests/e2e/create-campaign.mjs` checks creating a Campaign from the start page: the dialog makes one, shows the GM and Join links and can be cancelled; the sheet can be used on its own; and the start page is skipped when the address carries a link.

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

**Test points.** On staging, `/solo` lists ready-made adventures under the form for a new one, each already at a point worth trying: a scene waiting for its Check, a job ready to debrief, and so on. The page makes one by sending the steps in `src/test-points.ts` as a player would (docs/adr/0015). The start page lists ready-made group Campaigns too (`GROUP_POINTS`). They show only where the variable `TEST_POINTS` is `on`, which `wrangler.jsonc` sets for staging alone. Locally, use `npx wrangler dev --var TEST_POINTS:on`. A new feature or fix that is slow to reach by playing should add its own point there, and a line in `test/test-points.test.ts` for what must be true at it.

There is one staging site, so it shows whichever pull request ran last, and its database keeps the migrations of every pull request that ran there. If an abandoned migration gets in the way, delete the database (`npx wrangler d1 delete terminal-state-staging`), create it again (`npx wrangler d1 create terminal-state-staging --location weur`), and put the new id in `wrangler.jsonc`.

### Setting it up once

1. Create a Cloudflare API token at https://dash.cloudflare.com/profile/api-tokens from the "Edit Cloudflare Workers" template, add Account, D1, Edit, and limit the zone resources to `flying-ant.uk`. If the first run reports a missing permission the error names it.
2. Store it and the account id as repository secrets (the token is prompted for, so it never appears in a shell history or chat):

```sh
gh secret set CLOUDFLARE_API_TOKEN
gh secret set CLOUDFLARE_ACCOUNT_ID --body "<your account id>"
```

### Sign-in emails

Sign-in links are sent through [Resend](https://resend.com). Until this is done the app works through links alone and offers no sign-in.

1. In Resend, add the domain `terminal-state-mail.flying-ant.uk` and create the DNS records it shows in Cloudflare. Leave click and open tracking off: click tracking would send the one-time links through Resend's servers. To use another domain, change `EMAIL_FROM` in `wrangler.jsonc` (it is there twice, for production and staging).
2. Create a Resend API key with sending access only, limited to that domain.
3. Store it as a secret, from `app/`. Deploys keep it.

```sh
npx wrangler secret put RESEND_API_KEY --env staging
npx wrangler secret put RESEND_API_KEY --env=""
```

### Who can create Campaigns

The secret `REFEREE_EMAILS` lists the email addresses that can create group Campaigns, separated by commas. Everyone in `SOLO_EMAILS` (below) can too, so it is only needed for Referees who should not also get solo play. Without either, nobody can. Players do not need to be listed, and Campaigns that already exist keep working whoever made them. It is set as below, or in the Cloudflare dashboard under the Worker's Settings, Variables and Secrets.

```sh
npx wrangler secret put REFEREE_EMAILS --env staging
npx wrangler secret put REFEREE_EMAILS --env=""
```

### Who can start solo adventures

The secret `SOLO_EMAILS` lists the email addresses that can start solo adventures, separated by commas. Without it nobody can. It is a secret, not a variable in `wrangler.jsonc`, so that the addresses stay out of the repository. Set the whole list again to change it. Taking an address off does not close adventures it already has.

```sh
npx wrangler secret put SOLO_EMAILS --env staging
npx wrangler secret put SOLO_EMAILS --env=""
```

A manual release still works, apply new migrations first, then deploy:

```sh
npx wrangler d1 migrations apply terminal-state --remote
npm run deploy
```

The same for staging: `npx wrangler d1 migrations apply terminal-state-staging --remote --env staging`, then `npm run deploy:staging`.

`npx wrangler deploy --env="" --dry-run --outdir dist` shows what would be uploaded (the Worker, the one HTML file and the files in `public/`).


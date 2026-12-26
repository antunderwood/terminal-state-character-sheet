# The Referee's table asks every few seconds

A Referee needs to see rolls, Style and Conditions as they change (`app/src/table.ts`, the Table tab in `app/src/host-script.ts`).

- **The page asks, every 3 seconds.** The other choice was a Durable Object holding a WebSocket to each page. It would be about 2 seconds faster, and it is on the Free plan, but it is a second place that holds the state of a game, a new thing to migrate, deploy and test, and it still needs asking as a fallback when a connection drops. A roll takes longer than that to land on the player's own screen.
- **What it costs on the Free plan** (checked 2026-12-26: 100,000 requests, 5 million D1 rows read a day). An evening of four hours is about 4,800 requests and 150,000 rows. A hidden tab asks nothing, and after 10 minutes without a change the page asks every 15 seconds, so a tab forgotten overnight stays small too.
- **One request for everything**, with the Referee link only. Sheets are read by the database, not parsed in the Worker, which has 10 ms of CPU.
- **Edge is a number on the Campaign**, added to in the same batch as the roll that spent the Style. Adding up the roll log would have been wrong as soon as the log was cleared. Style spent on a talent makes no roll, so the sheet has its own button for it. Buttons send a change (+1), never a total, so a roll that arrives meanwhile still counts.
- **Game Meters are off until the Referee turns them on** (core p.258). Then the Worker takes their Steps off the characters' rolls, as it does solo. The player sees the meter's level in the result of such a roll, and nowhere else.
- **An NPC's roll is hidden until the Referee shows it.** The Worker leaves it out of what a player's link reads, rather than sending it marked as hidden for the page to skip. Shown is the exception, chosen for one roll at a time, because a roll shown by mistake cannot be taken back.

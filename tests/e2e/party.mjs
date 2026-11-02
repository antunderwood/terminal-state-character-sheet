// Browser checks for the party view: node tests/e2e/party.mjs (needs Chrome and npm install in app/).
import { start, stop, dump, api, check, finish, tokenOf } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));
const box=()=>document.getElementById('ts-gm-party');
const dlg=()=>document.getElementById('ts-party-dialog');`;

await start();
try {
  const c = await api("POST", "/api/campaigns", null, { name: "E2E party" });
  const gm = tokenOf(c.body.gmLink), join = tokenOf(c.body.joinLink);
  const j = await api("POST", "/api/join", join, { sheet: { _v: 1, name: "<b>Vex</b>", co: "Hacker", pr: "Black Hat", ht: "Human", rep: "7" } });
  const edit = tokenOf(j.body.editLink);

  // GM toggle: starts off, switches on, persists.
  const gmPage = await dump("#gm=" + gm, PRE + `
await w(1200);
o.startsOff=!!box()&&box().checked===false;
box().click();await w(800);
o.after=box().checked;
`);
  check("the GM dashboard has the toggle, off by default", gmPage.startsOff, gmPage);
  check("clicking it switches the party view on", gmPage.after === true, gmPage);
  const got = await api("GET", "/api/campaign", gm);
  check("the setting is stored", got.body.partyView === true, got.body);

  // Player: Edit link opens the panel with a summary, names as text.
  const player = await dump("#edit=" + edit, PRE + `
await w(1500);
document.getElementById('ts-party-btn').click();await w(800);
o.text=dlg()?dlg().textContent:'';o.html=dlg()?dlg().innerHTML:'';
`);
  check("a Player sees the party with their own character marked", /Vex/.test(player.text) && /\(you\)/.test(player.text) && /Hacker \/ Black Hat \/ Human/.test(player.text), player);
  check("names are shown as text, not markup", !/<b>Vex/.test(player.html) && /&lt;b&gt;/.test(player.html), player.html);
  check("no vitals or Rep appear", !/Rep|Cred|Health|7/.test(player.text.replace("Black Hat", "")), player.text);

  // Off again: clear message.
  await api("PUT", "/api/campaign/party-view", gm, { on: false });
  const off = await dump("#edit=" + edit, PRE + `
await w(1500);
document.getElementById('ts-party-btn').click();await w(800);
o.text=dlg().textContent;
`);
  check("with it off a Player gets a clear message", /GM has not shared/.test(off.text) && !/Vex/.test(off.text), off);

  // Join link: the join dialog offers the party too.
  await api("PUT", "/api/campaign/party-view", gm, { on: true });
  const joinPage = await dump("#join=" + join, PRE + `
await w(1200);
document.getElementById('ts-join-party').click();await w(800);
o.text=dlg()?dlg().textContent:'';
`);
  check("the Join dialog can show the party", /Vex/.test(joinPage.text) && !/\(you\)/.test(joinPage.text), joinPage);
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

// Browser checks for sharing and joining: the GM's Join link, a Player's first and later visits, links that
// do not work, and the phone layout: node tests/e2e/join.mjs (needs Chrome and npm install in app/).
import { start, stop, dump, api, campaign, character, check, finish } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));
const id=i=>document.getElementById(i);
const dlg=()=>id('ts-host-dialog');
const text=()=>dlg()?dlg().textContent:'';
const recent=()=>JSON.parse(localStorage.getItem('ts-recent')||'[]');`;
const UNKNOWN = "AAAAAAAAAAAAAAAAAAAAAA";

await start();
try {
  const c = await campaign("E2E joining");

  // 1. The GM sees the Campaign's name and its Join link, and a Player who joins appears without a reload.
  const gm = await dump("#gm=" + c.gm, PRE + `
await w(1000);
o.name=document.querySelector('#ts-gm h1').textContent;o.title=document.title;o.link=id('ts-gm-join').value;
await fetch('/api/join',{method:'POST',headers:{'x-link-token':'${c.join}'},body:JSON.stringify({sheet:{_v:1,name:'Late Lee'}})});
await w(17000);
o.roster=document.querySelector('#ts-gm table')?.textContent;o.status=id('ts-host-status').textContent;
o.remembered=recent().length;
const a=id('ts-roll-log-btn').getBoundingClientRect(),b=id('ts-roll-free-btn').getBoundingClientRect();o.apart=a.right<=b.left;
`);
  check("the dashboard and the tab carry the Campaign's name", gm.name === "E2E joining" && gm.title.startsWith("E2E joining"), gm);
  check("the dashboard shows the Join link", (gm.link || "").endsWith("/#join=" + c.join), gm);
  check("a Player who joins appears without a reload", /Late Lee/.test(gm.roster) && /Late Lee joined/.test(gm.status), gm);
  check("a GM link is not remembered on the device", gm.remembered === 0, gm);
  check("Roll log and Free roll do not overlap", gm.apart === true, gm);

  // 2. First visit: the Campaign is named, and the character's link is remembered and can be shown again.
  const first = await dump("#join=" + c.join, PRE + `
await w(500);o.dialog=text();o.party=!!id('ts-join-party');
id('ts-join-build').click();await w(1000);o.link=dlg().querySelector('input').value;
dlg().querySelectorAll('button')[1].click();await w(500);
const n=document.querySelector('[data-k="name"]');n.value='Vex';n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));await w(2000);
o.recent=recent();o.title=document.title;
id('ts-mylink-btn').click();await w(200);o.again=dlg().querySelector('input').value;
`);
  const token = (first.link || "").split("#edit=")[1];
  check("the Join dialog names the Campaign", /Join E2E joining/.test(first.dialog), first);
  check("there is no party button while the GM has not shared the party", first.party === false, first);
  check("the character is remembered by name, without its sheet", first.recent?.length === 1 && first.recent[0].name === "Vex" && first.recent[0].url.endsWith("#edit=" + token) && !("sheet" in first.recent[0]), first.recent);
  check("the tab is named after the character", first.title === "Vex - E2E joining - Terminal State", first.title);
  check("My link shows the same Edit link", !!token && first.again.endsWith("#edit=" + token), first);

  // 3. A second visit to the Join link leads back to that character, not only to a new one.
  const again = await dump("#join=" + c.join, PRE + `await w(500);o.dialog=text();o.buttons=[...dlg().querySelectorAll('button')].map(b=>b.textContent);`,
    { head: `localStorage.setItem('ts-recent',${JSON.stringify(JSON.stringify(first.recent))})` });
  check("coming back to the Join link offers the character first", again.buttons?.[0] === "Continue as Vex" && again.buttons.includes("Build a new character"), again);

  // 4. Links that do not work say so, and never offer to build or to create a Campaign.
  for (const kind of ["join", "edit", "gm"]) {
    const dead = await dump(`#${kind}=${UNKNOWN}`, PRE + "await w(800);o.dialog=text();o.build=!!id('ts-join-build');");
    check(`a dead ${kind} link says so`, /This link does not work/.test(dead.dialog) && !dead.build, dead);
  }
  const damaged = await dump("#edit=abc/def", PRE + "await w(500);o.dialog=text();");
  check("a damaged link says so", /This link does not work/.test(damaged.dialog), damaged);
  const sentence = await dump("#join=" + c.join + ").", PRE + "await w(500);o.dialog=text();");
  check("punctuation after a pasted link is ignored", /Join E2E joining/.test(sentence.dialog), sentence);

  // 5. In Play mode the GM's change reaches the Player, whose next tick is then saved without a conflict.
  const ada = await character(c.gm, { _v: 1, name: "Ada", hp: "4" });
  const live = await dump("#edit=" + ada.edit, PRE + `
await w(800);
await fetch('/api/roster/characters/${ada.id}',{method:'PUT',headers:{'x-link-token':'${c.gm}'},body:JSON.stringify({overwrite:true,sheet:{_v:1,name:'Ada Two',hp:'4'}})});
await w(32000);o.name=document.querySelector('[data-k="name"]').value;o.locked=document.querySelector('[data-k="name"]').readOnly;
document.querySelector('[data-k="hpt0"]').click();await w(2000);o.status=id('ts-host-status').textContent;
`, { budget: 90000 });
  check("a GM's change reaches an open sheet in Play mode", live.name === "Ada Two" && live.locked, live);
  check("the next tick is saved without a conflict", live.status === "Saved", live);
  const stored = await api("GET", "/api/character", ada.edit);
  check("the stored sheet has both changes", stored.body.sheet.name === "Ada Two" && stored.body.sheet.hpt0 === true, stored.body);

  // 6. On a phone nothing is wider than the screen, so dialogs and buttons are on it, and the builder's buttons are clear of the bar.
  const phone = await dump("", PRE + `
const f=document.createElement('iframe');f.style.cssText='position:fixed;top:0;left:0;z-index:99;border:0;width:390px;height:600px';f.src='/#join=${c.join}';document.body.appendChild(f);
for(let i=0;i<200&&!f.contentDocument.getElementById('ts-join-build');i++)await w(100);
const d=f.contentDocument,box=e=>e.getBoundingClientRect();
o.width=d.documentElement.scrollWidth;
o.dialogFits=box(d.getElementById('ts-host-dialog')).left>=0&&box(d.getElementById('ts-host-dialog')).right<=390;
d.getElementById('ts-join-build').click();for(let i=0;i<200&&!d.querySelector('#ts-host-dialog input');i++)await w(100);d.querySelectorAll('#ts-host-dialog button')[1].click();await w(600);
o.sheet=box(d.getElementById('p1')).width;o.builder=box(d.getElementById('bld')).height>0;o.clear=box(d.getElementById('bld')).bottom<=box(d.getElementById('ts-bar')).top+1;
const steps=d.querySelector('#bld .bc'),rows=e=>new Set([...e].map(b=>Math.round(box(b).top))).size;
o.stepRows=rows(steps.children);d.querySelectorAll('#bld .bc button')[8].click();await w(200);
const on=box(d.querySelector('#bld .bc .on'));o.stepShown=on.left>=0&&on.right<=390;
f.style.width='320px';await w(300);o.barRows=rows(d.querySelectorAll('#ts-bar>div>button'));
`, { webgl: true }); // in real time: the bar's height is measured as it is drawn
  check("the sheet fits a phone", phone.width <= 390, phone);
  check("the Join dialog fits a phone", phone.dialogFits === true, phone);
  check("the builder's buttons are clear of the bar", phone.builder && phone.clear, phone);
  check("the builder covers the sheet, without squeezing it", phone.sheet > 300 && phone.sheet === phone.width, phone);
  check("the builder's steps are one row, with the current one in view", phone.stepRows === 1 && phone.stepShown, phone);
  check("the bar is one row on a narrow phone", phone.barRows === 1, phone);
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

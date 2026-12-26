// Browser checks for the Edit and Play modes: node tests/e2e/modes.mjs (needs Chrome and npm install in app/).
import { readFileSync } from "node:fs";
import { start, stop, dump, api, check, finish, campaign, character } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));
const pressed=()=>{const b=document.querySelector('#ts-mode [aria-pressed="true"]');return b&&b.textContent};
const nm=()=>document.querySelector('[data-k="name"]');
const btn=(root,t)=>[...document.querySelector(root).querySelectorAll('button')].find(b=>b.textContent===t||b.getAttribute('aria-label')===t);
const plain=()=>[...document.querySelectorAll('input[data-k]')].filter(i=>!i.closest('.ro'));
const locks=()=>({
  inputs:plain().every(i=>i.readOnly&&i.getAttribute('aria-readonly')==='true'),
  selects:[...document.querySelectorAll('select[data-k]')].every(s=>s.disabled&&s.getAttribute('aria-disabled')==='true')});
const free=()=>({
  inputs:plain().every(i=>!i.readOnly&&!i.hasAttribute('aria-readonly')),
  selects:[...document.querySelectorAll('select[data-k]')].every(s=>!s.disabled)});`;

await start();
try {
  const { gm, join } = await campaign("E2E modes");
  const vex = await character(gm, { _v: 1, name: "Vex", body: "D10", st0: false });

  // The standalone sheet is untouched: no mode code in it at all.
  const sheetFile = readFileSync(new URL("../../terminal-state-character-sheet.html", import.meta.url), "utf8");
  check("the standalone sheet has no mode code", !/ts-mode|ts-host-mode|data-ts-lock/.test(sheetFile), null);

  // Existing character from an Edit link: Play mode, fields locked, tick boxes live and autosaved.
  const play = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
o.toggle=!!document.getElementById('ts-mode');o.pressed=pressed();o.locks=locks();
o.buttons=[...document.querySelectorAll('#ts-mode button')].map(b=>b.textContent);
o.ro=document.querySelector('.ro input').readOnly;
const st=document.querySelector('[data-k="st0"]');o.stBefore=st.classList.contains('on');
st.click();await w(300);o.stAfter=st.classList.contains('on');
document.querySelector('[data-k="hzSick"]').click();await w(1800);o.badge=document.getElementById('ts-host-status').textContent;
nm().value='Changed by script';nm().dispatchEvent(new Event('input',{bubbles:true}));
o.typed=nm().value;
o.printHidden=[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules]}catch(e){return []}}).some(r=>r.type===CSSRule.MEDIA_RULE&&/print/.test(r.conditionText||r.media.mediaText)&&/#ts-mode/.test(r.cssText));
o.rollButtons=document.querySelectorAll('.ts-roll-btn').length;
`);
  check("an existing character opens in Play with a visible Edit | Play toggle", play.toggle && play.pressed === "Play" && play.buttons.join("|") === "Edit|Play", play);
  check("in Play, text, number and select fields are read-only or disabled and announced", play.locks.inputs && play.locks.selects, play);
  check("derived read-only fields are left as the sheet has them", play.ro === true, play);
  check("in Play, tick boxes still toggle and autosave", play.stBefore === false && play.stAfter === true && play.badge === "Saved", play);
  const stored = await api("GET", "/api/character", vex.edit);
  check("the tick boxes were saved to the character", stored.body.sheet.st0 === true && stored.body.sheet.hzSick === true, stored.body.sheet);
  check("scripted values (builder, auto-fill) still reach a locked field", play.typed === "Changed by script", play);
  check("the toggle is hidden in print", play.printHidden, play);
  check("there are no Roll buttons", play.rollButtons === 0, play);

  // Gear found in play is added without leaving Play, and saved to the character.
  const gear = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
document.querySelector('#p2 [data-gear]').click();o.open=document.getElementById('gad').open;
[...document.querySelectorAll('#gad .card')].find(b=>b.dataset.p==='Rifle').click();
document.querySelector('#gad [data-g="close"]').click();await w(2000);
o.pressed=pressed();o.locks=locks();o.badge=document.getElementById('ts-host-status').textContent;
`);
  check("gear can be added in Play, which stays locked", gear.open && gear.pressed === "Play" && gear.locks.inputs && gear.badge === "Saved", gear);
  const armed = await api("GET", "/api/character", vex.edit);
  check("the added gear was saved to the character", armed.body.sheet.gi0 === "Rifle" && armed.body.sheet.rwam === "D8", armed.body.sheet);

  // The weapon window and the × beside a Gear row work in Play too.
  const weapon = await dump("#edit=" + vex.edit, PRE + `
await w(1500);const press=p=>document.querySelector('#gad [data-p="'+p+'"]').click(),val=k=>document.querySelector('[data-k='+k+']').value;
document.querySelector('#p1 [data-wpn=rw]').click();press('up|Night Sight');o.fitted=val('rwu');press('up|Night Sight');o.off=val('rwu');press('up|Lengthened');
document.querySelector('#gad [data-g="close"]').click();document.querySelector('#p1 [data-wpn=mw]').click();press('new|Knife');document.querySelector('#gad [data-g="close"]').click();
o.row=val('gi1');document.querySelector('#p2 [data-rm="1"]').click();o.gone=val('gi1')+val('mwt');
const t=document.querySelector('#gto button').getBoundingClientRect();o.undo=document.elementFromPoint(t.left+t.width/2,t.top+t.height/2)?.textContent;await w(2000);
o.pressed=pressed();o.locks=locks();o.badge=document.getElementById('ts-host-status').textContent;
`);
  check("a weapon can be upgraded and removed in Play, which stays locked", weapon.fitted === "Night Sight" && weapon.off === "" && weapon.row === "Knife" && weapon.gone === "" && weapon.pressed === "Play" && weapon.locks.inputs && weapon.badge === "Saved", weapon);
  check("Undo is not covered by the bar at the bottom", weapon.undo === "Undo", weapon);
  const fitted = await api("GET", "/api/character", vex.edit);
  check("the upgrade was saved to the character", fitted.body.sheet.rwu === "Lengthened" && fitted.body.sheet.rwrg === "Extreme" && fitted.body.sheet.mwt === "", fitted.body.sheet);

  // Switching to Edit unlocks, and edits autosave; the choice is saved in local storage only.
  const edit = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
document.getElementById('ts-mode-edit').click();await w(200);
document.getElementById('mo').click();o.pressed=pressed();o.free=free();o.bar=['ns','ra','clr'].map(i=>getComputedStyle(document.getElementById(i)).display);
nm().value='Vex Edited';nm().dispatchEvent(new Event('input',{bubbles:true}));await w(2000);
o.sent=JSON.stringify(window.__sent);
document.getElementById('ts-mode-play').click();await w(200);
document.getElementById('mo').click();o.back=locks();o.barPlay=['ra','clr'].map(i=>getComputedStyle(document.getElementById(i)).display);o.stored=localStorage.getItem('ts-host-mode');
`, { head: "window.__sent=[];var f=window.fetch;window.fetch=function(u,i){window.__sent.push([String(u),i&&i.body,i&&i.headers]);return f.apply(this,arguments)};" });
  check("Edit unlocks every field and Play locks them again", edit.pressed === "Edit" && edit.free.inputs && edit.free.selects && edit.back.inputs && edit.back.selects, edit);
  check("Clear sheet and Recalculate show in Edit and are hidden in Play", edit.bar.every((d) => d !== "none") && edit.barPlay.every((d) => d === "none"), edit);
  check("nothing is stored in local storage", edit.stored === null, edit);
  check("the mode is never sent to the server", !/ts-host-mode|"mode"/.test(edit.sent), edit.sent);
  const after = await api("GET", "/api/character", vex.edit);
  check("edits made in Edit mode autosave", after.body.sheet.name === "Vex Edited", after.body.sheet);

  // Nothing is remembered: an existing character always opens in Play, whatever an earlier visit chose.
  const again = await dump("#edit=" + vex.edit, PRE + "await w(1500);document.getElementById('mo').click();o.pressed=pressed();o.locked=locks();o.bar=['ra','clr'].map(i=>getComputedStyle(document.getElementById(i)).display);", { head: "localStorage.setItem('ts-host-mode','edit')" });
  check("an existing character always opens in Play", again.pressed === "Play" && again.locked.inputs && again.locked.selects && again.bar.every((d) => d === "none"), again);

  // New session works in Play, after a question (core p.55: Style goes back to its start each session; a Punk starts with 1).
  const punk = await character(gm, { _v: 1, name: "Punk", ss: "Punk", pd: "Never late", pdx: true, st0: true, st1: true, st2: true, cc0: true });
  const session = await dump("#edit=" + punk.edit, PRE + `
await w(1500);const press=()=>document.getElementById('ns').click(),styles=()=>[...Array(10).keys()].filter(i=>TSSheet.collect()['st'+i]===true).length;
o.shown=!!document.getElementById('ns').offsetParent;document.getElementById('mo').click();o.shown=o.shown&&['nc','nsq'].every(i=>document.getElementById(i).offsetParent);document.getElementById('mo').click();o.pressed=pressed();
window.confirm=q=>{o.asked=q;return false};press();o.no=styles();window.confirm=()=>true;press();o.yes=styles();await w(2000);
`);
  check("New session is there in Play, asks first, and No changes nothing", session.shown && session.pressed === "Play" && /Start a new session/.test(session.asked) && !/solo/.test(session.asked) && session.no === 3, session);
  const rested = (await api("GET", "/api/character", punk.edit)).body.sheet;
  check("Yes sets Style to its start and readies credit checks and Pride, and saves", session.yes === 1 && rested.st0 === true && !rested.st1 && !rested.cc0 && !rested.pdx, { session, rested });

  // Start session does the same for every character, and touches nothing else on their sheets.
  const other = await campaign("E2E session");
  const before = { _v: 1, name: "Ada", ss: "Punk", rep: "4", cred: "D6", st0: true, st1: true, cc2: true, pdx: true, hp: "5", hpt0: true, bodyc: true, zz: "kept" };
  const ada = await character(other.gm, before), lin = await character(other.gm, { _v: 1, name: "Lin", ss: "Citizen", st0: true });
  const start = await dump("#gm=" + other.gm, PRE + `
await w(1500);window.confirm=q=>{o.asked=q;return true};const real=window.fetch;let raced=false;
window.fetch=async(u,q)=>{if(!raced&&q&&q.method==='PUT'){raced=true;const s=(await(await real('/api/character',{headers:{'x-link-token':'${ada.edit}'}})).json()).sheet;s.hpt1=true;await real('/api/character',{method:'PUT',headers:{'x-link-token':'${ada.edit}','content-type':'application/json'},body:JSON.stringify({sheet:s,overwrite:true})})}return real(u,q)};
document.getElementById('ts-gm-session').click();await w(3000);
o.status=document.getElementById('ts-host-status').textContent;o.alert=document.querySelector('#ts-gm [role=alert]').textContent;o.inert=document.getElementById('ts-gm').inert;
`);
  const adaNow = (await api("GET", "/api/character", ada.edit)).body.sheet, linNow = (await api("GET", "/api/character", lin.edit)).body.sheet;
  check("Start session asks once, for everyone", /all 2 characters/.test(start.asked) && start.status === "Session started" && !start.alert && !start.inert, start);
  check("each character starts with their own Style", adaNow.st0 === true && !adaNow.st1 && !adaNow.cc2 && !adaNow.pdx && !linNow.st0, { adaNow, linNow });
  const same = (s) => JSON.stringify(Object.entries(s).filter(([k]) => !/^(st\d|cc\d|pdx)$/.test(k)).sort());
  check("nothing else changes, and a save made by the player meanwhile is kept", same(adaNow) === same({ ...before, hpt1: true }), adaNow);

  // The builder's last button leads to Play, and a phone opens on the condensed view until the player chooses.
  const built = await dump("#edit=" + punk.edit, PRE + `
await w(1500);window.confirm=()=>true;document.getElementById('bb').click();await w(300);
document.querySelectorAll('#bld .bc button')[13].click();const last=document.querySelector('#bld [data-a="next"]');o.words=last.textContent;last.click();await w(300);
o.pressed=pressed();o.rolls=document.querySelectorAll('[data-ts-roll]').length;o.open=document.getElementById('bld').classList.contains('open');o.view=TSSheet.view;
`);
  check("the builder ends in Play, ready to roll", built.words === "Ready to play" && built.pressed === "Play" && built.rolls > 15 && !built.open && built.view === "full", built);
  const small = await dump("", PRE + `
const f=document.createElement('iframe');f.style.cssText='position:fixed;top:0;left:0;z-index:99;border:0;width:360px;height:740px';document.body.appendChild(f);
const open=async()=>{f.src='about:blank';await w(100);f.src='/#edit=${vex.edit}';for(let i=0;i<100&&!f.contentDocument.querySelector('[data-ts-roll]');i++)await w(100);await w(300);return f.contentWindow};
let p=await open();o.first=p.TSSheet.view;o.bar=p.document.querySelector('.bar').offsetHeight;o.skill=[...p.document.querySelectorAll('[data-ts-roll="stealth"]')].find(x=>x.offsetParent).getBoundingClientRect().top;o.wide=p.document.documentElement.scrollWidth;
p.document.getElementById('ts-mode-edit').click();o.edit=p.TSSheet.view;p.document.getElementById('ts-mode-play').click();
p.document.querySelector('[data-view="full"]').click();p=await open();o.chosen=p.TSSheet.view;
`, { webgl: true });
  check("a phone opens with the skills on the first screen", small.first === "condensed" && small.skill < 740 && small.wide <= 360 && small.edit === "full", small);
  check("the top bar takes no more than two rows on a phone", small.bar <= 80, small);
  check("a phone keeps the full sheet once the player has chosen it", small.chosen === "full", small);

  // Builder and Load from file switch to Edit first.
  const builder = await dump("#edit=" + vex.edit, PRE + `
await w(1500);o.start=pressed();
window.confirm=()=>true;
document.getElementById('bb').click();await w(500);
o.afterBuilder=pressed();o.free=free();o.remembered=localStorage.getItem('ts-host-mode');
document.getElementById('ts-mode-play').click();await w(200);
const dt=new DataTransfer();dt.items.add(new File(['{}'],'a.json'));const fi=document.getElementById('fi');fi.files=dt.files;fi.dispatchEvent(new Event('change',{bubbles:true}));await w(300);
o.afterLoad=pressed();o.free2=free();
`);
  check("opening the builder switches to Edit first", builder.start === "Play" && builder.afterBuilder === "Edit" && builder.free.inputs && builder.free.selects, builder);
  check("the automatic switch is not remembered", builder.remembered === null, builder);
  check("Load from file switches to Edit first", builder.afterLoad === "Edit" && builder.free2.inputs && builder.free2.selects, builder);

  // New character from a Join link: Edit mode, builder open. The Join dialog has no toggle.
  const joined = await dump("#join=" + join, PRE + `
await w(1200);
o.dialogToggle=!!document.getElementById('ts-mode');
document.getElementById('ts-join-build').click();await w(1500);
document.getElementById('ts-host-dialog').querySelectorAll('button')[1].click();await w(1000);
o.pressed=pressed();o.free=free();
`);
  check("the Join dialog has no toggle", joined.dialogToggle === false, joined);
  check("a new character opens in Edit mode, unlocked", joined.pressed === "Edit" && joined.free.inputs && joined.free.selects, joined);

  // Review fixes: the builder only switches to Edit if it proceeds.
  const declined = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
window.confirm=()=>false;
document.getElementById('bb').click();await w(400);
o.afterDeclined=pressed();
`);
  check("declining the builder's clear prompt stays in Play", declined.afterDeclined === "Play", declined);
  const loadFile = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
document.getElementById('imp').click();await w(300);o.afterClick=pressed();
const dt=new DataTransfer();dt.items.add(new File(['{}'],'a.json',{type:'application/json'}));
const fi=document.getElementById('fi');fi.files=dt.files;fi.dispatchEvent(new Event('change',{bubbles:true}));await w(500);
o.afterFile=pressed();
`);
  check("Load from file switches to Edit only once a file is chosen", loadFile.afterClick === "Play" && loadFile.afterFile === "Edit", loadFile);
  const sheetOwn = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
document.getElementById('ts-mode-edit').click();await w(200);
const sel=document.querySelector('select[data-k="body"]');sel.disabled=true;
document.getElementById('ts-mode-play').click();await w(200);
document.getElementById('ts-mode-edit').click();await w(200);
o.stillDisabled=sel.disabled;
`);
  check("a select the sheet disabled itself stays disabled after unlocking", sheetOwn.stillDisabled === true, sheetOwn);

  // No link: no toggle.
  const bare = await dump("", PRE + "await w(1200);o.toggle=!!document.getElementById('ts-mode');");
  check("no toggle without a link", bare.toggle === false, bare);

  // GM: an opened character starts in Play; the toggle goes with the character.
  const gmPage = await dump("#gm=" + gm, PRE + `
await w(1200);o.dashToggle=!!document.getElementById('ts-mode');
[...document.querySelectorAll('#ts-gm button')].find(b=>b.textContent==='Open').click();await w(1200);
o.pressed=pressed();o.locks=locks();o.visible=document.getElementById('ts-mode').style.display!=='none';
document.getElementById('ts-mode-edit').click();await w(200);o.free=free();
document.getElementById('ts-gm-back').click();await w(1500);
o.backVisible=document.getElementById('ts-mode').style.display!=='none';
`);
  check("the GM dashboard has no toggle", gmPage.dashToggle === false, gmPage);
  check("an opened character starts in Play, locked, with the toggle", gmPage.pressed === "Play" && gmPage.locks.inputs && gmPage.locks.selects && gmPage.visible, gmPage);
  check("the GM can switch to Edit, and the toggle goes on leaving", gmPage.free.inputs && gmPage.free.selects && gmPage.backVisible === false, gmPage);

  // The condensed view: rolls in Play, saves its ticks, and Edit goes to the full sheet and back.
  const reyes = await character(gm, { _v: 1, name: "Reyes", body: "D10", bodyc: true, melee: "D10", hp: "5", fw: "4", arr: "D8", cred: "D6" });
  const brief = await dump("#edit=" + reyes.edit, PRE + `
await w(1500);
const P=document.getElementById('p0'),shown=()=>[...document.querySelectorAll('.page')].filter(p=>p.offsetHeight).map(p=>p.id).join();
document.querySelector('[data-view="condensed"]').click();await w(200);
o.shown=shown();o.targets=[...P.querySelectorAll('[data-ts-roll]')].map(x=>x.getAttribute('data-ts-roll'));
P.querySelector('[data-ts-roll="melee"]').click();await w(4000);o.rolled=document.getElementById('ts-dice-detail').textContent;
P.querySelector('[data-b="hp-"]').click();await w(1800);o.badge=document.getElementById('ts-host-status').textContent;
o.stillTargets=!!P.querySelector('[data-ts-roll="melee"]');
document.getElementById('ts-mode-edit').click();await w(200);o.edit=shown();
document.getElementById('ts-mode-play').click();await w(200);o.play=shown();
document.getElementById('ts-mode-edit').click();await w(200);document.querySelector('[data-view="condensed"]').click();await w(200);o.fromEdit=shown()+' '+pressed();
`);
  check("the condensed view replaces the full sheet and rolls the same things", brief.shown === "p0" && brief.targets.length === 20 && ["body", "melee", "mv", "datamine", "armor", "firewall", "credit"].every((k) => brief.targets.includes(k)), brief);
  check("a skill on the condensed view rolls with the Condition counted", /MELEE: D10 = \d+, D8 = \d+\./.test(brief.rolled), brief);
  check("damage taken on the condensed view is saved, and its rows still roll", brief.badge === "Saved" && brief.stillTargets && (await api("GET", "/api/character", reyes.edit)).body.sheet.hpt0 === true, brief);
  check("Edit shows the full sheet, Play goes back to the condensed view", brief.edit === "p1,p2" && brief.play === "p0", brief);
  check("choosing the condensed view while editing goes to Play", brief.fromEdit === "p0 Play", brief);
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

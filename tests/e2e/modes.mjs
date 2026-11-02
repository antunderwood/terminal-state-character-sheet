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

  // Switching to Edit unlocks, and edits autosave; the choice is saved in local storage only.
  const edit = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
document.getElementById('ts-mode-edit').click();await w(200);
o.pressed=pressed();o.free=free();o.remembered=localStorage.getItem('ts-host-mode');
nm().value='Vex Edited';nm().dispatchEvent(new Event('input',{bubbles:true}));await w(2000);
o.sent=JSON.stringify(window.__sent);
document.getElementById('ts-mode-play').click();await w(200);
o.back=locks();o.rememberedPlay=localStorage.getItem('ts-host-mode');
`, { head: "window.__sent=[];var f=window.fetch;window.fetch=function(u,i){window.__sent.push([String(u),i&&i.body,i&&i.headers]);return f.apply(this,arguments)};" });
  check("Edit unlocks every field and Play locks them again", edit.pressed === "Edit" && edit.free.inputs && edit.free.selects && edit.back.inputs && edit.back.selects, edit);
  check("the choice is stored in local storage", edit.remembered === "edit" && edit.rememberedPlay === "play", edit);
  check("the mode is never sent to the server", !/ts-host-mode|"mode"/.test(edit.sent), edit.sent);
  const after = await api("GET", "/api/character", vex.edit);
  check("edits made in Edit mode autosave", after.body.sheet.name === "Vex Edited", after.body.sheet);

  // Remembered choice overrides the default, survives a reload, and falls back if storage fails.
  const remembered = await dump("#edit=" + vex.edit, PRE + "await w(1500);o.pressed=pressed();o.free=free();", { head: "localStorage.setItem('ts-host-mode','edit')" });
  check("a remembered Edit choice overrides the Play default", remembered.pressed === "Edit" && remembered.free.inputs && remembered.free.selects, remembered);
  const reload = await dump("#edit=" + vex.edit, PRE + `
if(self!==top)return;
await w(1500);
document.getElementById('ts-mode-edit').click();
const fr=document.createElement('iframe');fr.src=location.href;document.body.appendChild(fr);await w(3000);
const d=fr.contentDocument;o.framePressed=d.querySelector('#ts-mode [aria-pressed="true"]').textContent;
`);
  check("the remembered choice survives a reload", reload.framePressed === "Edit", reload);
  const broken = await dump("#edit=" + vex.edit, PRE + `
await w(1500);o.start=pressed();o.lockedAtStart=locks();
document.getElementById('ts-mode-edit').click();await w(200);o.after=pressed();o.free=free();
`, { head: "Storage.prototype.getItem=function(){throw new Error('blocked')};Storage.prototype.setItem=function(){throw new Error('blocked')};" });
  check("if storage fails the default applies and the toggle still works", broken.start === "Play" && broken.lockedAtStart.inputs && broken.after === "Edit" && broken.free.inputs && broken.free.selects, broken);

  // Builder and Load from file switch to Edit first, without changing the remembered choice.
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

  // Review fixes: a remembered Play choice must not lock a new character; the builder only switches if it proceeds.
  const joinedRemembered = await dump("#join=" + join, PRE + `
await w(1200);
document.getElementById('ts-join-build').click();await w(1500);
document.getElementById('ts-host-dialog').querySelectorAll('button')[1].click();await w(1000);
o.pressed=pressed();o.free=free();o.remembered=localStorage.getItem('ts-host-mode');
`, { head: "localStorage.setItem('ts-host-mode','play')" });
  check("a remembered Play choice does not lock a new character, and stays remembered", joinedRemembered.pressed === "Edit" && joinedRemembered.free.inputs && joinedRemembered.free.selects && joinedRemembered.remembered === "play", joinedRemembered);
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
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

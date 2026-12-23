// Browser checks for the host script fixes: node tests/e2e/review.mjs (needs Chrome and npm install in app/).
import { start, stop, dump, api, campaign, character, check, finish, tokenOf } from "./lib.mjs";

// In every page: confirm says yes (and records the question), fetch is logged, and a test can make
// requests fail by setting window.failIf = (method, url) => boolean.
const PRE = `window.confirm=q=>{(window.asked=window.asked||[]).push(q);return true};
const calls=[];const realFetch=window.fetch;window.failIf=null;
window.fetch=(u,i)=>{const m=(i&&i.method)||'GET';calls.push(m+' '+u);if(window.failIf&&window.failIf(m,String(u)))return Promise.reject(new TypeError('network down'));return realFetch(u,i)};
const w=ms=>new Promise(r=>setTimeout(r,ms));
const waitFor=async(f,ms=20000)=>{for(let t=0;t<ms;t+=100){if(f())return true;await w(100)}return false}; // wait for the state, not a fixed delay
// The same after picking a file: Chrome's virtual clock runs on while a file is read, but not while a request is open.
const waitForFile=async f=>{for(let i=0;i<200;i++){if(f())return true;await realFetch('/api/session');await w(20)}return false};
const badge=()=>document.getElementById('ts-host-status').textContent;
const nm=()=>document.querySelector('[data-k="name"]');
const typeName=v=>{nm().value=v;nm().dispatchEvent(new Event('input',{bubbles:true}))};
const vis=id=>{const e=document.getElementById(id);return !!e&&getComputedStyle(e).display!=='none'};
const btn=(root,t)=>[...document.querySelectorAll(root+' button')].find(b=>b.textContent===t||b.getAttribute('aria-label')===t);
const puts=()=>calls.filter(c=>c.startsWith('PUT'));
const stored=()=>Object.keys(localStorage).filter(k=>k==='terminal-state-sheet');`;
const SEED_LOCAL = `try{localStorage.setItem('terminal-state-sheet',JSON.stringify({name:'Stale local copy',co:'Hacker'}))}catch(e){}`;

await start();
try {
  // 1. The status badge never saves a sheet that was not loaded for that character.
  {
    const c = await campaign("E2E retry");
    const a = await character(c.gm, { name: "Alpha", hp: "5" });
    const b = await character(c.gm, { name: "Bravo", hp: "6" });
    const o = await dump("#gm=" + c.gm, PRE + `
await w(500);
btn('#ts-gm','Open Alpha').click();await w(1000);o.openedA=nm().value;
document.getElementById('ts-gm-back').click();await w(1500);o.afterBack=nm().value;
window.failIf=(m,u)=>m==='GET'&&u.endsWith('/${b.id}');
btn('#ts-gm','Open Bravo').click();await w(1000);
o.failBadge=badge();o.dashboardBack=vis('ts-gm');o.sheetWhileFailed=nm().value;
calls.length=0;document.getElementById('ts-host-status').click();await w(1000);
o.retryWhileDown={puts:puts(),gets:calls.filter(x=>x.startsWith('GET')).length,badge:badge()};
window.failIf=null;calls.length=0;document.getElementById('ts-host-status').click();await w(1500);
o.retryWorked={puts:puts(),name:nm().value,badge:badge(),dashboardHidden:!vis('ts-gm')};
typeName('Bravo edited');await w(2500);o.afterEdit={puts:puts().length,badge:badge()};
`);
    const now = (await api("GET", `/api/roster/characters/${b.id}`, c.gm)).body;
    const alpha = (await api("GET", `/api/roster/characters/${a.id}`, c.gm)).body;
    check("1: opening A then Back clears the sheet", o.openedA === "Alpha" && o.afterBack === "", o);
    check("1: a failed load shows the dashboard and a retry badge", /click to retry/.test(o.failBadge) && o.dashboardBack && o.sheetWhileFailed === "", o);
    check("1: retry while still down re-runs the load and PUTs nothing", o.retryWhileDown.puts.length === 0 && o.retryWhileDown.gets >= 1, o.retryWhileDown);
    check("1: retry when back up loads B and PUTs nothing", o.retryWorked.puts.length === 0 && o.retryWorked.name === "Bravo" && o.retryWorked.dashboardHidden, o.retryWorked);
    check("1: B autosaves normally once loaded", o.afterEdit.puts === 1 && o.afterEdit.badge === "Saved", o.afterEdit);
    check("1: Alpha was never overwritten, Bravo holds its own edit", alpha.sheet.name === "Alpha" && now.sheet.name === "Bravo edited" && now.sheet.hp === "6", { alpha, now });
  }

  // 2. A failed "Overwrite with mine" leaves the banner usable and retry resends it.
  {
    const c = await campaign("E2E overwrite");
    const ch = await character(c.gm, { name: "Orig" });
    const o = await dump("#edit=" + ch.edit, PRE + `
await w(300);
await realFetch('/api/character',{method:'PUT',headers:{'x-link-token':'${ch.edit}','content-type':'application/json'},body:JSON.stringify({overwrite:true,sheet:{name:'Elsewhere'}})});
typeName('Mine');await w(2000);
o.conflict={badge:badge(),banner:!!document.getElementById('ts-host-conflict')};
window.failIf=()=>true;
btn('#ts-host-conflict','Overwrite with mine').click();await w(1000);
o.failed={badge:badge(),buttonsDisabled:[...document.querySelectorAll('#ts-host-conflict button')].map(b=>b.disabled),banner:!!document.getElementById('ts-host-conflict')};
window.failIf=null;document.getElementById('ts-host-status').click();await w(1500);
o.retried={badge:badge(),banner:!!document.getElementById('ts-host-conflict')};
`);
    const now = (await api("GET", "/api/character", ch.edit)).body;
    check("2: conflict banner shows", /Conflict/.test(o.conflict.badge) && o.conflict.banner, o.conflict);
    check("2: failed overwrite re-enables the banner buttons and offers retry", o.failed.banner && o.failed.buttonsDisabled.every((d) => !d) && /Overwrite failed/.test(o.failed.badge), o.failed);
    check("2: retry resends the overwrite", o.retried.badge === "Saved" && !o.retried.banner && now.sheet.name === "Mine", { o: o.retried, now });
  }

  // 3 and 6. Start refused with a participant in the trash (message shown); Delete and Trash texts.
  {
    const c = await campaign("E2E trash text");
    const a = await character(c.gm, { name: "Alpha" });
    const b = await character(c.gm, { name: "Bravo" });
    const sc = (await api("POST", "/api/scenarios", c.gm, { name: "Heist", participants: [a.id, b.id] })).body;
    await api("DELETE", `/api/roster/characters/${b.id}`, c.gm);
    const o = await dump("#gm=" + c.gm, PRE + `
await w(500);
btn('#ts-gm-scenarios','Open Scenario Heist').click();await w(500);
btn('#ts-gm-scenarios','Start Scenario').click();await w(1500);
o.startMsg=document.querySelector('#ts-gm-scenarios [role=status]').textContent;
o.status=document.querySelector('.scenario-status').textContent;
btn('#ts-gm','Delete Alpha').click();await w(1000);
o.deleteQuestion=window.asked[window.asked.length-1];
o.trashRows=[...document.querySelectorAll('#ts-gm-trash li span')].map(s=>s.textContent);
`);
    check("3: Start shows the server's reason and the Scenario stays not started", /trash/i.test(o.startMsg) && /Restore/i.test(o.startMsg) && /Not started/.test(o.status), o);
    check("6: the Delete confirmation says the character and its Snapshots are removed after 30 days", /After 30 days the character and its Snapshots are permanently removed/.test(o.deleteQuestion), o.deleteQuestion);
    check("6: every character row in the Trash says so too", o.trashRows.filter((t) => /^Character:/.test(t)).length === 2 && o.trashRows.filter((t) => /^Character:/.test(t)).every((t) => /permanently removed/.test(t)), o.trashRows);
    void sc;
  }

  // 8. Nothing is written to localStorage in host mode, and a stale copy is removed.
  {
    const c = await campaign("E2E local");
    const ch = await character(c.gm, { name: "Hosted" });
    const o = await dump("#edit=" + ch.edit, PRE + `
await w(300);o.name=nm().value;o.keysAfterLoad=stored();
typeName('Hosted edit');await w(2000);o.keysAfterEdit=stored();o.badge=badge();
`, { head: SEED_LOCAL });
    check("8: edit link: stale copy removed and sheet shows the server's character", o.name === "Hosted" && o.keysAfterLoad.length === 0, o);
    check("8: edit link: an edit autosaves to the server and writes nothing locally", o.keysAfterEdit.length === 0 && o.badge === "Saved", o);
    const g = await dump("#gm=" + c.gm, PRE + `
await w(500);btn('#ts-gm','Open Hosted edit').click();await w(1000);
typeName('GM edit');await w(2000);o.keys=stored();o.name=nm().value;
document.getElementById('ts-gm-back').click();await w(1500);o.keysAfterBack=stored();
`, { head: SEED_LOCAL });
    check("8: GM: opening and editing a character writes nothing locally", g.keys?.length === 0 && g.keysAfterBack?.length === 0 && g.name === "GM edit", g);
    const j = await dump("#join=" + c.join, PRE + `
document.getElementById('ts-join-build').click();await w(1500);
const d=document.getElementById('ts-host-dialog');d.querySelectorAll('button')[1].click();await w(800);
typeName('Joined');await w(2000);o.keys=stored();o.badge=badge();
`, { head: SEED_LOCAL });
    check("8: join flow: building a character writes nothing locally", j.keys.length === 0 && j.badge === "Saved", j);
  }

  // 9. Snapshot View: nothing of the Snapshot stays on the sheet, saves or local storage after Back.
  {
    const c = await campaign("E2E snapshot");
    const a = await character(c.gm, { name: "Before", hp: "5" });
    const sc = (await api("POST", "/api/scenarios", c.gm, { name: "Run", participants: [a.id] })).body;
    await api("POST", `/api/scenarios/${sc.id}/start`, c.gm);
    await api("PUT", `/api/roster/characters/${a.id}`, c.gm, { sheet: { name: "After", hp: "5" }, overwrite: true });
    const o = await dump("#gm=" + c.gm, PRE + `
await w(500);
btn('#ts-gm-scenarios','Open Scenario Run').click();await w(1000);
[...document.querySelectorAll('#ts-gm-snapshots button')].find(b=>b.textContent==='View').click();await w(1000);
o.view={name:nm().value,banner:!!document.getElementById('ts-snap-banner')};
calls.length=0;
document.querySelector('#ts-snap-banner button').click();await w(1000);
o.back={name:nm().value,banner:!!document.getElementById('ts-snap-banner'),dashboard:vis('ts-gm'),disabled:[...document.querySelectorAll('input,select,textarea')].filter(e=>!e.closest('[id^="ts-"]')&&e.disabled).length};
typeName('typed after back');await w(2500);
o.afterBack={puts:puts(),keys:stored(),badge:badge()};
btn('#ts-gm','Open After').click();await w(1000);o.reopened=nm().value;
`);
    check("9: View shows the Snapshot read-only", o.view.name === "Before" && o.view.banner, o.view);
    check("9: Back clears the sheet, restores controls and returns to the dashboard", o.back.name === "" && !o.back.banner && o.back.dashboard && o.back.disabled === 0, o.back);
    check("9: edits after Back are not saved or stored locally", o.afterBack.puts.length === 0 && o.afterBack.keys.length === 0, o.afterBack);
    check("9: opening the live character afterwards shows live data", o.reopened === "After", o);
  }

  // 11. A sheet that cannot be applied: Edit link dialog first, clear error, no autosave over the import.
  {
    const c = await campaign("E2E odd import");
    const odd = { _v: 1, name: "Boom", co: "Medic", pr: "Nonsense", ht: "Alien", ss: "King", hp: "4" };
    const o = await dump("#join=" + c.join, PRE + `
const order=[];const realApply=TSSheet.apply;
TSSheet.apply=x=>{order.push('apply:'+(x&&x.name));if(x&&x.name==='Boom')throw new Error('cannot load');return realApply(x)};
const dt=new DataTransfer();dt.items.add(new File([JSON.stringify(${JSON.stringify(odd)})],'odd.json',{type:'application/json'}));
const inp=document.getElementById('ts-join-file');inp.files=dt.files;inp.dispatchEvent(new Event('change',{bubbles:true}));await waitForFile(()=>{const x=document.getElementById('ts-host-dialog');return !!x&&!!x.querySelector('input')});
const d=document.getElementById('ts-host-dialog');o.dialogFirst=!!d&&!!d.querySelector('input')&&!order.includes('apply:Boom');
const link=d.querySelector('input').value;o.token=/#edit=([A-Za-z0-9_-]+)$/.exec(link)[1];
d.querySelectorAll('button')[1].click();await waitFor(()=>!!document.getElementById('ts-host-problem'));await w(300);
o.problem=document.getElementById('ts-host-problem')&&document.getElementById('ts-host-problem').textContent;o.badge=badge();
calls.length=0;typeName('typed');await w(2500);o.puts=puts();
const r=await realFetch('/api/character',{headers:{'x-link-token':o.token}});o.linkStatus=r.status;o.stored=(await r.json()).sheet;
`);
    check("11: the Edit link dialog is shown before the sheet is applied", o.dialogFirst === true, o);
    check("11: a failing apply shows a clear error and a failed badge", /could not be opened/.test(o.problem || "") && /Could not show/.test(o.badge), o);
    check("11: no autosave is subscribed, the link works and the import is intact", o.puts.length === 0 && o.linkStatus === 200 && o.stored.name === "Boom" && o.stored.co === "Medic", o);
    // The sheet itself now loads the same data with the unknown values blank.
    const o2 = await dump("#join=" + c.join, PRE + `
const dt=new DataTransfer();dt.items.add(new File([JSON.stringify(${JSON.stringify(odd)})],'odd.json',{type:'application/json'}));
const inp=document.getElementById('ts-join-file');inp.files=dt.files;inp.dispatchEvent(new Event('change',{bubbles:true}));await waitForFile(()=>{const x=document.getElementById('ts-host-dialog');return !!x&&!!x.querySelector('input')});
document.getElementById('ts-host-dialog').querySelectorAll('button')[1].click();await waitFor(()=>nm().value==='Boom'&&badge()==='Saved');await w(300);
o.sheet={name:nm().value,co:TSSheet.collect().co,ht:TSSheet.collect().ht,hp:TSSheet.collect().hp};o.badge=badge();o.problem=!!document.getElementById('ts-host-problem');
`);
    check("11: a made-up concept imports and opens with the unknown values blank", o2.sheet.name === "Boom" && o2.sheet.co === "" && o2.sheet.ht === "" && o2.sheet.hp === "4" && o2.badge === "Saved" && !o2.problem, o2);
    // A stored sheet the sheet cannot show (edit link reload): clear error, nothing saved.
    const ch = await character(c.gm, { name: "Boom" });
    const o3 = await dump("#edit=" + ch.edit, PRE + `
await w(300);o.badge=badge();o.problem=!!document.getElementById('ts-host-problem');
calls.length=0;typeName('typed');await w(2500);o.puts=puts();
`, { beforeHost: "const r0=TSSheet.apply;TSSheet.apply=x=>{if(x&&x.name==='Boom')throw new Error('no');return r0(x)}" });
    check("11: reloading a stored sheet that cannot be shown does not subscribe to autosave", /Could not show/.test(o3.badge) && o3.problem && o3.puts.length === 0, o3);
    void tokenOf;
  }

  // 12. After Delete from the Roster, the previously opened character does not keep autosaving.
  {
    const c = await campaign("E2E delete open");
    const a = await character(c.gm, { name: "Doomed" });
    const o = await dump("#gm=" + c.gm, PRE + `
await w(500);
btn('#ts-gm','Open Doomed').click();await w(1000);
typeName('Doomed edited');await w(2000);
document.getElementById('ts-gm-back').click();await w(1500);
btn('#ts-gm','Delete Doomed edited').click();await w(1500);
calls.length=0;typeName('ghost edit');await w(2500);
o.afterDelete={puts:puts(),badge:badge()};
`);
    const live = (await api("GET", "/api/roster", c.gm)).body.characters;
    check("12: no saves are sent for a deleted character after the edit", o.afterDelete.puts.length === 0 && live.length === 0, { o: o.afterDelete, live });
    void a;
  }
  // 13. Opening another character does not show the previous character's wizard progress.
  {
    const c = await campaign("E2E fresh");
    await character(c.gm, { name: "Alpha" });
    await character(c.gm, { name: "Bravo" });
    const o = await dump("#gm=" + c.gm, PRE + `
await w(500);
const PL=document.getElementById('bld');
btn('#ts-gm','Open Alpha').click();await w(1200);
document.getElementById('bb').click();await w(500);
const ht=PL.querySelector('[data-f="ht"]');ht.value='Human';ht.dispatchEvent(new Event('change',{bubbles:true}));await w(800);
o.alpha={open:PL.classList.contains('open'),ticks:PL.querySelectorAll('.bc .ok').length};
document.getElementById('ts-gm-back').click();await w(1500);
o.afterBack=PL.classList.contains('open');
btn('#ts-gm','Open Bravo').click();await w(1500);
o.bravo={open:PL.classList.contains('open'),name:nm().value,ht:document.querySelector('[data-k=ht]').value};
document.getElementById('bb').click();await w(500);
o.reopened={open:PL.classList.contains('open'),ticks:PL.querySelectorAll('.bc .ok').length,step:(PL.querySelector('.bc .on')||{}).textContent};
`);
    check("13: the wizard shows progress while building Alpha", o.alpha && o.alpha.open && o.alpha.ticks >= 1, o.alpha);
    check("13: going back to the Roster closes the wizard", o.afterBack === false, o);
    check("13: opening Bravo leaves the wizard closed and Bravo's own data on the sheet", o.bravo && o.bravo.open === false && o.bravo.name === "Bravo" && o.bravo.ht === "", o.bravo);
    check("13: opening the wizard for Bravo starts at step 1 with nothing ticked", o.reopened && o.reopened.open && o.reopened.ticks === 0 && /1 Humanity/.test(o.reopened.step || ""), o.reopened);
  }

} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

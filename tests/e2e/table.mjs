// Browser checks for the Referee's Table tab (ADR 0017): node tests/e2e/table.mjs (needs Chrome and npm install in app/).
import { start, stop, dump, api, campaign, character, check, finish } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));const id=x=>document.getElementById(x);const text=x=>id(x).textContent;const shown=x=>id(x).getClientRects().length>0;
const edge=()=>document.querySelector('#ts-gm-edge output').textContent;window.confirm=()=>true;`;

await start();
try {
  const { gm } = await campaign("E2E table");
  const empty = await dump("#gm=" + gm, PRE + `o.setup=shown('ts-gm-setup');o.table=shown('ts-gm-table');id('ts-gm-tab-table').click();o.text=text('ts-gm-crew')+text('ts-gm-rolls');`);
  check("with nobody in it, the page opens on Setup, and Table says so", empty.setup && !empty.table && /No characters yet/.test(empty.text) && /No rolls yet/.test(empty.text), empty);

  const vex = await character(gm, { _v: 1, name: "<b>Vex</b>", co: "Hacker", hp: "5", hpt0: true, rs: "4", fw: "3", st0: true, st1: true, techc: true });
  await character(gm, { _v: 1, name: "Moth", hp: "5", rs: "2", rst0: true, rst1: true });
  // The page does the player's part itself, with the player's link, and is then left to notice.
  const player = `const asVex=(m,p,b)=>fetch(p,{method:m,headers:{'x-link-token':'${vex.edit}','content-type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());`;
  const live = await dump("#gm=" + gm, PRE + player + `
o.table=shown('ts-gm-table');o.setup=shown('ts-gm-setup');o.crew=text('ts-gm-crew');o.html=id('ts-gm-crew').innerHTML;o.edge=edge();
await asVex('POST','/api/rolls',{label:'DATAMINE',dice:[8,8],modifier:0,attribute:'tech',styleSpent:2});
const s=(await asVex('GET','/api/character')).sheet;s.st0=s.st1=false;await asVex('PUT','/api/character',{sheet:s,overwrite:true});
await w(4000);o.edgeAfter=edge();o.rolls=text('ts-gm-rolls');o.fresh=document.querySelectorAll('#ts-gm-rolls .ts-new').length;o.crewAfter=text('ts-gm-crew');
document.querySelector('[aria-label="Edge down 1"]').click();await w(600);o.spent=edge();
o.metersHidden=!shown('ts-gm-survival');id('ts-gm-meters').click();await w(600);o.metersShown=shown('ts-gm-survival');
for(let i=0;i<3;i++){document.querySelector('[aria-label="Survival up 1"]').click();await w(400)}o.survival=text('ts-gm-survival');
id('ts-gm-session').click();await w(3000);o.edgeReset=edge();o.rollsReset=text('ts-gm-rolls');o.status=text('ts-host-status');
document.querySelector('[aria-label="Open the sheet of Moth"]').click();await w(1200);o.opened=document.querySelector('[data-k=name]').value;id('ts-gm-back').click();await w(1500);o.back=shown('ts-gm-table');`);
  check("with characters it opens on Table, with their state as text", live.table && !live.setup && /Health4\/5/.test(live.crew) && /Style2/.test(live.crew) && /Confused/.test(live.crew) && /Broken/.test(live.crew) && !/<b>Vex/.test(live.html), live);
  check("a player's roll, Style and Edge arrive by themselves", live.edge === "0" && live.edgeAfter === "2" && /DATAMINE/.test(live.rolls) && live.fresh === 1 && /Style0/.test(live.crewAfter), live);
  check("Edge is spent with a button", live.spent === "1", live);
  check("the meters show only when used, and say what they do", live.metersHidden && live.metersShown && /1 Step off BODY and FLEX/.test(live.survival), live);
  check("Start session empties Edge and the rolls", live.edgeReset === "0" && /No rolls yet/.test(live.rollsReset) && live.status === "Session started", live);
  check("a sheet opens from the table and leads back to it", live.opened === "Moth" && live.back, live);
  const sheet = (await api("GET", "/api/character", vex.edit)).body;
  check("a player's page is told nothing about Edge or the meters", !/edge|surviv/i.test(JSON.stringify(sheet)), sheet);

  await api("PATCH", "/api/table", gm, { edge: 1 });
  const cards = await dump("#gm=" + gm, PRE + `
o.can=!id('ts-gm-draw').disabled;id('ts-gm-draw').click();await w(800);o.card=text('ts-gm-cards');o.edge=edge();o.cannot=id('ts-gm-draw').disabled;
id('ts-gm-downtime').click();await w(800);o.downtime=document.querySelector('#ts-gm-cards article').textContent;id('ts-gm-card-away').click();await w(800);o.gone=!document.querySelector('#ts-gm-cards article');`);
  check("an encounter card is drawn for 1 Edge, and not without it", cards.can && /♣/.test(cards.card) && cards.edge === "0" && cards.cannot, cards);
  check("a Downtime Event replaces it, and it can be put away", cards.downtime && !/♣/.test(cards.downtime) && cards.gone, cards);

  await api("PATCH", "/api/table", gm, { edge: 2 });
  const npc = await dump("#gm=" + gm, PRE + `
id('ts-gm-npc').click();await w(300);id('ts-roll-label').value='Guard';id('ts-roll-free-a').value=id('ts-roll-free-b').value='12';id('ts-roll-free-weapon').value='8';id('ts-roll-go').click();
for(let i=0;i<150&&!/success|Failed|Mishap/i.test(text('ts-dice-head'));i++)await w(100);o.detail=text('ts-dice-detail');o.push=text('ts-roll-push-slot');await w(3500);
const row=()=>document.querySelector('#ts-gm-rolls li').textContent;o.row=row();document.querySelector('#ts-gm-rolls .ts-roll-show').click();await w(1500);o.after=row();o.button=!!document.querySelector('#ts-gm-rolls .ts-roll-show');`);
  const seen = (await api("GET", "/api/rolls", vex.edit)).body.rolls[0];
  check("a roll for an NPC is the Referee's alone until shown, with a reroll for Edge", /weapon D8/.test(npc.detail) && (/Reroll for 2 Edge/.test(npc.push) || /mishap/i.test(npc.detail)) && /Guard \(only you see this\)/.test(npc.row) && !/only you/.test(npc.after) && !npc.button && seen.label === "Guard", { npc, seen });

  const end = await dump("#gm=" + gm, PRE + `
id('ts-gm-end').click();await w(600);o.crewHidden=!shown('ts-gm-crew');const tick=(k,i,n)=>document.querySelectorAll('#ts-gm-debrief input[data-kind='+k+'][data-row="'+i+'"]')[n].click();
tick('ap',0,0);tick('ap',1,0);tick('rep',5,0);tick('ap',0,1);o.totals=text('ts-gm-totals');
document.querySelector('#ts-gm-debrief button.ts-main').click();await w(1200);o.said=text('ts-gm-debrief');o.back=shown('ts-gm-crew');
id('ts-gm-end').click();await w(600);o.again=text('ts-gm-debrief');[...document.querySelectorAll('#ts-gm-debrief button')].pop().click();o.closed=!shown('ts-gm-debrief');`);
  check("End session asks the debrief's questions for each character and adds up", end.crewHidden && end.totals === "<b>Vex</b>: AP +2, Rep \u22121. Moth: AP +1, Rep 0.", end);
  check("finishing puts it on the sheets and says so", /AP \+2/.test(end.said) && end.back && (await api("GET", "/api/character", vex.edit)).body.sheet.ap === "2", end);
  check("a second debrief of the same session says there was one", /already had its debrief/.test(end.again) && end.closed, end);

  const phone = await dump("", `const f=document.createElement('iframe');f.style.cssText='width:320px;height:700px;border:0';f.src='/?p#gm=${gm}';document.body.append(f);await new Promise(r=>setTimeout(r,4000));
const g=f.contentDocument.getElementById('ts-gm');o.wide=g.scrollWidth;o.table=!f.contentDocument.getElementById('ts-gm-table').hidden;`);
  check("it fits a 320 px phone", phone.table && phone.wide <= 320, phone);
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

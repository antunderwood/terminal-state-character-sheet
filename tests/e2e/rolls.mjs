// Browser checks for the dice roller: node tests/e2e/rolls.mjs (needs Chrome and npm install in app/).
import { start, stop, dump, api, check, finish, campaign, character } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));
const dlg=id=>document.getElementById(id);`;

await start();
try {
  const { gm, join } = await campaign("E2E rolls");
  // BODY D10 with Wounded on rolls as D8; MELEE D10.
  const vex = await character(gm, { _v: 1, name: "<b>Vex</b>", body: "D10", bodyc: true, melee: "D10" });

  const page = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
o.buttons=document.querySelectorAll('.ts-roll-btn').length;o.mode=document.querySelector('#ts-mode [aria-pressed="true"]').textContent;
document.querySelector('[data-ts-roll="melee"]').click();await w(300);
o.title=dlg('ts-roll-dialog').querySelector('h2').textContent;
o.pool=dlg('ts-roll-dialog').querySelector('p').textContent;
dlg('ts-roll-go').click();await w(1000);
o.result=dlg('ts-roll-result').textContent;
// A mishap on the base dice stops a push, so roll again until the panel offers one.
for(let i=0;i<20&&!document.querySelector('#ts-roll-push-slot .ts-roll-push');i++){dlg('ts-roll-go').click();await w(600);}
o.pushOffered=!!document.querySelector('#ts-roll-push-slot .ts-roll-push');
if(o.pushOffered){document.querySelector('#ts-roll-push-slot .ts-roll-push').click();await w(800);}
o.pushed=dlg('ts-roll-result').textContent;
o.pushGone=!document.querySelector('#ts-roll-push-slot .ts-roll-push');
dlg('ts-roll-dialog').close();await w(200);
document.getElementById('ts-roll-log-btn').click();await w(1000);
o.logText=dlg('ts-roll-log').textContent;o.logHtml=dlg('ts-roll-log').innerHTML;
`);
  check("there are no Roll buttons and an Edit link opens in Play", page.buttons === 0 && page.mode === "Play", page);
  check("the panel names the skill", page.title === "Roll MELEE", page);
  check("the dice are the Wounded attribute (D8) and the skill (D10)", page.pool === "Dice: D8 + D10", page);
  check("the roll shows each die and the successes", /Vex/.test(page.result) && /D10=\d+ D8=\d+/.test(page.result) && /success/.test(page.result), page);
  check("a Push button is offered and the outcome is shown as text", page.pushOffered && /Pushed: D10: \d+ -> \d+, D8: \d+ -> \d+/.test(page.pushed) && /ill effect|Condition|fumble|surplus/.test(page.pushed), page);
  check("the Push button goes once the roll is pushed", page.pushGone, page);
  check("the log lists the roll as text", /MELEE/.test(page.logText) && /<b>Vex<\/b>/.test(page.logText) && !/<b>Vex/.test(page.logHtml), page);

  const logged = await api("GET", "/api/rolls", gm);
  check("the roll is in the Campaign log with the dice the sheet sent", logged.body.rolls.length >= 1 && JSON.stringify(logged.body.rolls[0].request.dice) === "[8,10]" && logged.body.rolls.some((r) => r.result.push) && logged.body.rolls[0].request.attribute === "body", logged.body);

  // An empty skill value is untrained: no skill die, never an invented D6. Gear and reliability are sent.
  const untrained = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
const sel=document.querySelector('select[data-k="melee"]');sel.selectedIndex=-1;
document.querySelector('[data-ts-roll="melee"]').click();await w(300);
o.pool=dlg('ts-roll-dialog').querySelector('p').textContent;
dlg('ts-roll-gear').click();dlg('ts-roll-reliability').value='8';
dlg('ts-roll-go').click();await w(1000);
o.result=dlg('ts-roll-result').textContent;
`);
  check("an empty skill sends no skill die", untrained.pool === "Dice: D8", untrained);
  const untrainedLog = (await api("GET", "/api/rolls", gm)).body.rolls[0];
  check("the dice sent are the attribute only", JSON.stringify(untrainedLog.request.dice) === "[8]", untrainedLog);
  check("gear and the reliability die reach the Worker", untrainedLog.request.gear === true && untrainedLog.request.reliabilityDie === 8, untrainedLog);

  const helped = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
document.querySelector('[data-ts-roll="melee"]').click();await w(300);
const add=dlg('ts-roll-add-helper');
add.click();add.click();add.click();add.click();
o.rows=document.querySelectorAll('.ts-roll-helper').length;
o.note=dlg('ts-roll-helper-note').textContent;
document.querySelectorAll('.ts-roll-helper')[0].value='8';
dlg('ts-roll-passive').checked=true;
dlg('ts-roll-go').click();await w(1000);
o.result=dlg('ts-roll-result').textContent;
`);
  check("a fourth helper is refused in the panel", helped.rows === 3 && /At most 3/.test(helped.note), helped);
  check("the result names the helper die and that the roll is passive", /\(helper\)/.test(helped.result) && /passive/.test(helped.result), helped);
  const helpedLog = await api("GET", "/api/rolls", gm);
  const last = helpedLog.body.rolls[0];
  check("the helper dice and passive flag reach the Worker", JSON.stringify(last.request.helpers) === "[8,6,6]" && last.request.passive === true && last.result.dice.filter((d) => d.kind === "helper").length === 3, last);

  const free = await dump("#gm=" + gm, PRE + `
await w(1500);
dlg('ts-roll-free-btn').click();await w(300);
dlg('ts-roll-free-a').value='8';
dlg('ts-roll-go').click();await w(300);
o.needsLabel=dlg('ts-roll-result').textContent;
dlg('ts-roll-label').value='Security door';
dlg('ts-roll-go').click();await w(1000);
o.result=dlg('ts-roll-result').textContent;
`);
  check("a free roll needs a label, then rolls as GM", /needs a label/.test(free.needsLabel) && /^GM, Security door: D8=\d+/.test(free.result), free);

  const targets = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
const row=k=>document.querySelector('[data-ts-roll="'+k+'"]');
const title=()=>{const d=dlg('ts-roll-dialog');return d&&d.open?d.querySelector('h2').textContent:null};
const close=()=>{const d=dlg('ts-roll-dialog');if(d&&d.open)d.close();return w(100)};
const press=(el,key)=>el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
o.count=document.querySelectorAll('[data-ts-roll]').length;
o.attrs=['body','flex','tech','cool'].every(k=>row(k));
o.skills=['endure','force','melee','agility','shoot','stealth','datamine','fix','heal','observe','persuade','street'].every(k=>row(k));
o.drive=!document.querySelector('[data-k="mv"]').closest('[data-ts-roll]');
const r=row('melee');
o.a11y=r.getAttribute('role')==='button'&&r.tabIndex===0&&getComputedStyle(r).cursor==='pointer'&&r.getAttribute('aria-label')==='Roll MELEE';
r.focus();o.focusStyle=(r.matches(':focus-visible'),getComputedStyle(r).outlineStyle);
// A disabled select swallows clicks, so its die is click-through (pointer-events) and the hexagon around it gets the click.
o.dieThrough=getComputedStyle(document.querySelector('[data-k="melee"]')).pointerEvents==='none';
document.querySelector('[data-k="melee"]').parentElement.click();await w(300);o.dieClick=title();await close();
document.querySelector('[data-k="meleen"]').click();await w(300);o.inputClick=title();await close();
r.querySelector('label.ln').click();await w(300);o.labelClick=title();await close();
row('flex').click();await w(300);o.attrClick=title();await close();
document.querySelector('[data-k="bodyc"]').click();await w(300);o.tick=title();await close();
press(row('shoot'),'Enter');await w(300);o.enter=title();await close();
press(row('body'),' ');await w(300);o.space=title();await close();
document.getElementById('ts-mode-edit').click();await w(200);
o.editMarks=document.querySelectorAll('[data-ts-roll],.ts-target,[role="button"][aria-label^="Roll "]').length;
o.editPointer=getComputedStyle(document.querySelector('[data-k="melee"]').closest('.sk')).cursor;
document.querySelector('[data-k="melee"]').closest('.sk').click();document.querySelector('[data-k="body"]').closest('.ah').click();
document.querySelector('[data-k="melee"]').dispatchEvent(new Event('input',{bubbles:true}));await w(300);
o.editPanel=title();
document.getElementById('ts-mode-play').click();await w(200);
o.backCount=document.querySelectorAll('[data-ts-roll]').length;
o.logBtn=!!dlg('ts-roll-log-btn');
`);
  check("play mode makes the 4 attributes and 12 skills targets, not Drive", targets.count === 16 && targets.attrs && targets.skills && targets.drive, targets);
  check("targets look clickable, are focusable buttons with a focus outline", targets.a11y && targets.focusStyle !== "none", targets);
  check("clicking the locked die, its read-only input or the label opens the skill panel", targets.dieThrough && targets.dieClick === "Roll MELEE" && targets.inputClick === "Roll MELEE" && targets.labelClick === "Roll MELEE", targets);
  check("clicking an attribute opens its panel, but its Condition tick box does not", targets.attrClick === "Roll FLEX" && targets.tick === null, targets);
  check("Enter and Space open the panel", targets.enter === "Roll SHOOT" && targets.space === "Roll BODY", targets);
  check("in Edit mode there are no targets, no pointer and no panel", targets.editMarks === 0 && targets.editPointer !== "pointer" && targets.editPanel === null, targets);
  check("switching back to Play restores the targets", targets.backCount === 16 && targets.logBtn, targets);

  // Review fixes: Condition toggle usable in Play, one tab stop per target, Enter on a child, stale panel closed.
  const review = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
const t=document.querySelector('[data-k="bodyc"]');
const dlgOpen=()=>{const d=dlg('ts-roll-dialog');return !!(d&&d.open)};
o.toggleEvents=getComputedStyle(t).pointerEvents!=='none';
const before=t.classList.contains('on');
t.click();await w(1800);
o.toggled=t.classList.contains('on')!==before;o.panelAfterToggle=dlgOpen();o.badge=document.getElementById('ts-host-status').textContent;
o.tabs=[...document.querySelectorAll('.ts-target input,.ts-target select')].filter(f=>!f.classList.contains('tg')).every(f=>f.tabIndex===-1);
const inp=document.querySelector('[data-k="meleen"]');
inp.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await w(300);
o.childEnter=dlgOpen()?dlg('ts-roll-dialog').querySelector('h2').textContent:null;
o.openBefore=dlgOpen();
document.getElementById('ts-mode-edit').click();await w(200);
o.closedOnEdit=o.openBefore&&!dlgOpen();
o.tabsBack=document.querySelectorAll('[data-ts-tab]').length>0||document.querySelector('[data-k="meleen"]').getAttribute('tabindex')==='-1';
document.getElementById('ts-mode-play').click();await w(200);
document.querySelector('[data-k="shoot"]').closest('.sk').click();await w(300);
o.reopened=dlgOpen();
`);
  check("the Condition toggle works in Play without opening the panel, and saves", review.toggleEvents && review.toggled && review.panelAfterToggle === false && review.badge === "Saved", review);
  const toggled = await api("GET", "/api/character", vex.edit);
  check("the Condition tick was stored", typeof toggled.body.sheet.bodyc === "boolean", toggled.body.sheet.bodyc);
  check("locked fields inside targets leave the tab order, and it is restored in Edit", review.tabs && review.tabsBack === false, review);
  check("Enter on a focused field inside a target rolls", review.childEnter === "Roll MELEE", review);
  check("switching mode closes an open roll panel", review.closedOnEdit && review.reopened, review);

  const joinPage = await dump("#join=" + join, PRE + `
await w(1500);
o.buttons=document.querySelectorAll('[data-ts-roll]').length;o.log=!!dlg('ts-roll-log-btn');
`);
  check("a Join link alone gets no roller", joinPage.buttons === 0 && joinPage.log === false, joinPage);

  const gmPage = await dump("#gm=" + gm, PRE + `
window.confirm=q=>{o.asked=q;return true};
await w(1500);
document.getElementById('ts-gm-clear-rolls').click();await w(1000);
`);
  check("the GM dashboard's Clear roll log button asks first", /Clear the roll log/.test(gmPage.asked || ""), gmPage);
  const cleared = await api("GET", "/api/rolls", gm);
  check("Clear roll log empties the Campaign's log", cleared.body.rolls.length === 0, cleared.body);
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

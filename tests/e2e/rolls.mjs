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
o.buttons=document.querySelectorAll('.ts-roll-btn').length;
document.querySelector('[data-roll="melee"]').click();await w(300);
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
  check("skills and attributes each get a Roll button", page.buttons === 16, page);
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
document.querySelector('[data-roll="melee"]').click();await w(300);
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
document.querySelector('[data-roll="melee"]').click();await w(300);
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

  const joinPage = await dump("#join=" + join, PRE + `
await w(1500);
o.buttons=document.querySelectorAll('.ts-roll-btn').length;o.log=!!dlg('ts-roll-log-btn');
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

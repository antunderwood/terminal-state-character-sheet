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
dlg('ts-roll-dialog').close();await w(200);
document.getElementById('ts-roll-log-btn').click();await w(1000);
o.logText=dlg('ts-roll-log').textContent;o.logHtml=dlg('ts-roll-log').innerHTML;
`);
  check("skills and attributes each get a Roll button", page.buttons === 16, page);
  check("the panel names the skill", page.title === "Roll MELEE", page);
  check("the dice are the Wounded attribute (D8) and the skill (D10)", page.pool === "Dice: D8 + D10", page);
  check("the roll shows each die and the successes", /Vex/.test(page.result) && /D10=\d+ D8=\d+/.test(page.result) && /success/.test(page.result), page);
  check("the log lists the roll as text", /MELEE/.test(page.logText) && /<b>Vex<\/b>/.test(page.logText) && !/<b>Vex/.test(page.logHtml), page);

  const logged = await api("GET", "/api/rolls", gm);
  check("the roll is in the Campaign log with the dice the sheet sent", logged.body.rolls.length === 1 && JSON.stringify(logged.body.rolls[0].request.dice) === "[8,10]", logged.body);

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

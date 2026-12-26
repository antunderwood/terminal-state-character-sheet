// Browser checks for the dice roller: node tests/e2e/rolls.mjs (needs Chrome and npm install in app/).
import { start, stop, dump, api, check, finish, campaign, character } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));
const id=x=>document.getElementById(x);
const row=k=>document.querySelector('[data-ts-roll="'+k+'"]');
const done=async()=>{for(let i=0;i<150;i++){await w(100);if(id('ts-dice-head')&&!/^(Rolling|)$/.test(id('ts-dice-head').textContent))break}};
const roll=async k=>{row(k).click();await done();return id('ts-dice-head').textContent+' | '+id('ts-dice-detail').textContent};
const pick=(x,v)=>{id(x).value=v;id(x).dispatchEvent(new Event('change',{bubbles:true}))};`;

await start();
try {
  const { gm, join } = await campaign("E2E rolls");
  // BODY D10 with Wounded on rolls as D8; MELEE D10. Weapon and armor dice are typed by hand on the sheet.
  const vex = await character(gm, { _v: 1, name: "<b>Vex</b>", body: "D10", bodyc: true, melee: "D10", mwa: "D8", rwa: "d10", rwam: "8", arr: "D8", fw: "4", fwt0: true, cred: "D6", st0: true, st1: true });
  const log = async () => (await api("GET", "/api/rolls", gm)).body.rolls;

  const page = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
o.buttons=document.querySelectorAll('.ts-roll-btn').length;o.mode=document.querySelector('#ts-mode [aria-pressed="true"]').textContent;
o.idle=id('ts-dice').offsetHeight;o.width=id('ts-dice').offsetWidth;o.trayHidden=id('ts-dice-tray').hidden;o.how=!!id('ts-dice-how').offsetHeight;id('ts-dice-options').open=true;o.howOpen=!!id('ts-dice-how').offsetHeight;id('ts-dice-options').open=false;o.style=!id('ts-dice-options').open&&id('ts-dice-style-up').offsetHeight>0;o.styleSays=id('ts-dice-style-line').textContent;const y=()=>id('ts-dice-style-up').getBoundingClientRect().top,y0=y();id('ts-dice-style-up').click();o.note=id('ts-dice-style-note').offsetHeight>0&&id('ts-dice-style-note').textContent;o.moved=y()-y0;id('ts-dice-style-down').click();o.again=id('ts-dice').offsetHeight;
o.result=await roll('melee');o.howGone=!id('ts-dice-how').offsetHeight;
for(let i=0;i<20&&!document.querySelector('#ts-roll-push-slot .ts-roll-push');i++)await roll('melee');
o.pushOffered=!!document.querySelector('#ts-roll-push-slot .ts-roll-push');o.cost=id('ts-push-cost').offsetHeight>0;o.failed=id('ts-dice-head').textContent!=='Failed'||/you need 6 or higher/.test(id('ts-dice-detail').textContent);
if(o.pushOffered){document.querySelector('#ts-roll-push-slot .ts-roll-push').click();await w(300);await done();}
o.pushed=id('ts-dice-detail').textContent;
o.pushGone=!document.querySelector('#ts-roll-push-slot .ts-roll-push')&&!id('ts-push-cost').offsetHeight;
id('ts-dice-hide').click();o.hidden=id('ts-dice-tray').hidden;
id('ts-roll-log-btn').click();await w(1000);
o.logText=id('ts-roll-log').textContent;o.logHtml=id('ts-roll-log').innerHTML;
`);
  check("there are no Roll buttons and an Edit link opens in Play", page.buttons === 0 && page.mode === "Play", page);
  check("before a roll the panel is one row, and says how to roll once unfolded", page.trayHidden && !page.how && page.howOpen && page.idle < 60 && page.again === page.idle && page.width <= 330, page);
  check("Style can be spent without unfolding anything, and says it adds a success without moving the buttons", page.style && /^Style/.test(page.styleSays) && /1 success each/.test(page.note) && page.moved === 0, page);
  check("one click rolls the Wounded attribute (D8), the skill (D10) and the weapon die (D8)", /MELEE: D10 = \d+, D8 = \d+, weapon D8 = \d+/.test(page.result), page);
  check("a Push button is offered and the outcome is shown as text", page.pushOffered && /MELEE pushed: /.test(page.pushed), page);
  check("a push says what it costs, and a failure what was needed", page.cost && page.failed && page.howGone, page);
  check("the Push button goes once the roll is pushed", page.pushGone, page);
  check("the dice can be hidden", page.hidden, page);
  check("the log lists the roll as text", /MELEE/.test(page.logText) && /<b>Vex<\/b>/.test(page.logText) && !/<b>Vex/.test(page.logHtml), page);
  const logged = await log();
  const first = logged[logged.length - 1];
  check("the sheet's dice, weapon and attribute reach the Worker", JSON.stringify(first.request) === JSON.stringify({ dice: [8, 10], modifier: 0, accuracyDie: 8, attribute: "body", attack: "normal", gear: true, reliabilityDie: 8 }) && logged.some((r) => r.result.push), first);

  // On a wide screen the sheet makes room, so the open panel covers no part of it.
  for (const size of ["1440,900", "1280,900"]) {
    const room = await dump("#edit=" + vex.edit, PRE + `
await w(1500);o.how=id('ts-dice-how').offsetHeight>0;await roll('observe');const left=id('ts-dice').getBoundingClientRect().left;o.open=!id('ts-dice-tray').hidden;
o.right=Math.max(...[...document.querySelectorAll('.page')].map(p=>p.getBoundingClientRect().right));o.left=left;o.wide=document.documentElement.scrollWidth-innerWidth;`, { size });
    check("the dice panel is beside the sheet at " + size, room.open && room.how && room.right > 0 && room.right <= room.left && room.wide <= 0, room);
  }

  // An empty skill value is untrained: no skill die, never an invented D6.
  await dump("#edit=" + vex.edit, PRE + `
await w(1500);
document.querySelector('select[data-k="endure"]').selectedIndex=-1;await roll('endure');`);
  check("an empty skill sends the attribute die only", JSON.stringify((await log())[0].request.dice) === "[8]", (await log())[0]);

  // Style can be set only up to what the sheet has left, and follows the sheet.
  // On a character of its own: a failed push above may have given Vex a Style.
  const cool = await character(gm, { _v: 1, name: "Cool", body: "D8", melee: "D8", st0: true, st1: true });
  const style = await dump("#edit=" + cool.edit, PRE + `
await w(1500);
const up=id('ts-dice-style-up'),box=k=>document.querySelector('[data-k="'+k+'"]').click(),now=()=>id('ts-dice-style').textContent+(up.disabled?' full: ':' open: ')+(id('ts-dice-style-note').hidden?id('ts-dice-style-line').textContent:id('ts-dice-style-note').textContent);
o.start=now();up.click();up.click();up.click();o.two=now();o.tall=id('ts-dice').offsetHeight;
box('st0');o.one=now();box('st1');o.none=now();
for(const k of ['st0','st1','st2','st3'])box(k);for(let i=0;i<5;i++)up.click();o.cap=now();
for(const k of ['st2','st3'])box(k);id('ts-dice-style-down').click();id('ts-dice-style-down').click();await w(2000);`);
  check("Style stops at what the character has left, says so, and stays small", /^0 open: Style-/.test(style.start) && /^2 full: That is all/.test(style.two) && style.tall < 140, style);
  check("unticking Style on the sheet lowers it, down to none to spend", /^1 full/.test(style.one) && /^0 full: No Style to spend/.test(style.none), style);
  check("with more than 3 Style, 3 is still the most", /^3 full: Style: 1 success/.test(style.cap), style);

  // A group sheet marks what a roll does: Style spent (core p.227), and after a failed push a Condition and 1 Style (p.225).
  const die = (value) => ({ size: 8, value, kind: "base" });
  const roll = { id: "x", roller: "Mark", label: "MELEE", createdAt: 1, request: { dice: [8, 8], modifier: 0, attribute: "body" }, result: { dice: [die(2), die(3)], successes: 0, success: false, passive: false, style: 0 } };
  const spent = { ...roll, id: "y", request: { ...roll.request, styleSpent: 1 }, result: { ...roll.result, successes: 1, success: true } };
  const pushed = { ...roll, result: { ...roll.result, push: { before: roll.result.dice, after: [die(2), die(3)], successes: 0, success: false, condition: "physical", styleGained: 1 } } };
  const fake = `const f=window.fetch;window.fetch=(u,q)=>{const m=q&&q.method;if(m==='POST'&&/rolls.x.push$/.test(u))return Promise.resolve(new Response(${JSON.stringify(JSON.stringify(pushed))}));if(m==='POST'&&/rolls$/.test(u))return Promise.resolve(new Response(JSON.parse(q.body).styleSpent?${JSON.stringify(JSON.stringify(spent))}:${JSON.stringify(JSON.stringify(roll))}));if(!m&&/rolls$/.test(u))return Promise.resolve(new Response(${JSON.stringify(JSON.stringify({ rolls: [roll] }))}));return f(u,q)};`;
  const STYLES = `const styles=()=>[0,1,2,3].filter(i=>TSSheet.collect()['st'+i]===true).length;const wounded=()=>TSSheet.collect().bodyc===true;`;
  const mark = await character(gm, { _v: 1, name: "Mark", body: "D8", melee: "D8", st0: true, st1: true });
  const marks = await dump("#edit=" + mark.edit, PRE + STYLES + `
await w(1500);id('ts-dice-style-up').click();o.spend=await roll('melee');o.one=styles();
await roll('melee');o.before=wounded();document.querySelector('#ts-roll-push-slot .ts-roll-push').click();await w(300);await done();o.push=id('ts-dice-detail').textContent;o.two=styles();o.wounded=wounded();o.reroll=!!id('ts-reroll-ask');await w(2000);
`, { head: fake });
  const markNow = (await api("GET", "/api/character", mark.edit)).body.sheet;
  check("Style spent on a group roll comes off the sheet, and it says so", marks.one === 1 && /1 from Style, now off the sheet/.test(marks.spend), marks);
  check("a failed push marks the Condition and the Style gained, and both are saved", !marks.before && marks.wounded && marks.two === 2 && /Wounded and 1 Style, now on the sheet/.test(marks.push) && markNow.bodyc === true && markNow.st0 && markNow.st1, { marks, markNow });
  // Style on a talent: the number set, off the sheet, and Edge for the Referee.
  const onTalent = await dump("#edit=" + mark.edit, PRE + STYLES + `
await w(1500);const b=id('ts-dice-talent');o.idle=b.hidden;id('ts-dice-style-up').click();o.one=b.textContent;let said='';window.confirm=t=>{said=t;return false};b.click();await w(300);o.asked=said;o.kept=styles();
window.confirm=()=>true;id('ts-dice-style-up').click();o.two=b.textContent;b.click();await w(800);o.left=styles();o.said=id('ts-roll-result').textContent;o.hidden=b.hidden;await w(1500);`);
  const edge = (await api("GET", "/api/table", gm)).body.edge;
  check("Style is spent on a talent after a question, comes off the sheet and becomes Edge", onTalent.idle && /Spend 1 Style/.test(onTalent.one) && /gains 1 Edge/.test(onTalent.asked) && onTalent.kept === 2 && /Spend 2/.test(onTalent.two) && onTalent.left === 0 && /2 Style spent/.test(onTalent.said) && onTalent.hidden && edge === 2, { onTalent, edge });
  check("rolling again stays a solo thing", marks.reroll === false, marks);
  // The Referee pushes someone else's roll from the log, then makes a free roll, while a character is open.
  const open = await character(gm, { _v: 1, name: "Open", body: "D8", melee: "D8", st0: true, st1: true });
  const bystander = await dump("#gm=" + gm, PRE + STYLES + `
await w(1500);document.querySelector('[aria-label="Open Open"]').click();await w(1500);o.start=styles();
id('ts-roll-log-btn').click();await w(500);document.querySelector('#ts-roll-log .ts-roll-push').click();await w(800);id('ts-roll-log').close();o.log=styles()+' '+wounded();
id('ts-dice-style-up').click();await roll('melee');o.own=styles();
id('ts-roll-free-btn').click();await w(200);id('ts-roll-free-a').value='8';id('ts-roll-label').value='Door';id('ts-roll-go').click();await w(100);await done();o.free=styles();
`, { head: fake });
  check("a Referee's rolls mark only the sheet they were made on", bystander.start === 2 && bystander.log === "2 false" && bystander.own === 1 && bystander.free === 1, bystander);

  // Every option under "Next roll", and that options for one roll are used up by it.
  const options = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
id('ts-dice-options').open=true;
const add=document.querySelectorAll('.ts-dice-helper');
add[1].click();add[0].click();add[0].click();add[0].click();o.full=add[0].disabled;
pick('ts-dice-shoot','burst');id('ts-dice-steps-up').click();
o.set=id('ts-dice-set').textContent;
o.burst=await roll('shoot');
o.after=id('ts-dice-set').textContent;
pick('ts-dice-shoot','follow');o.follow=await roll('shoot');o.followPush=!!document.querySelector('#ts-roll-push-slot button');
pick('ts-dice-shoot','quick');await roll('shoot');
pick('ts-dice-melee','none');await roll('melee');
id('ts-dice-style-up').click();o.style=await roll('fix');o.stylePush=!!document.querySelector('#ts-roll-push-slot button');
pick('ts-dice-datalink','8');await roll('datamine');await roll('persuade');await roll('heal');
o.kept=id('ts-dice-set').textContent;o.own=[...id('ts-dice-datalink').options].filter(x=>x.textContent.includes('(yours)')).map(x=>x.value).join();
`);
  const sent = (await log()).slice(0, 8).reverse().map((r) => r.request);
  check("a fourth helper cannot be added", options.full && JSON.stringify(sent[0].helpers) === "[8,6,6]", options);
  check("the folded line says what is set, and one roll uses it up", /\+1 Step, Burst, Helpers D8 D6 D6/.test(options.set) && options.after === "Standard" && sent[1].helpers === undefined && sent[1].modifier === 0, options);
  check("a burst rolls two weapon dice and the ammo die", (options.burst.match(/weapon D10/g) || []).length === 2 && /Ammo die D8=\d/.test(options.burst), options);
  check("a full-auto follow-up rolls the ammo die and offers no push", /ammo D8 = \d/.test(options.follow) && !options.followPush, options);
  check("a quick shot is sent as one, and unarmed Melee sends no weapon", sent[2].attack === "quick" && sent[3].accuracyDie === undefined && sent[3].gear === undefined, sent);
  check("Style adds a success and offers no push", /1 from Style/.test(options.style) && !options.stylePush && sent[4].styleSpent === 1, options);
  check("hacking adds the datalink die to Datamine and Persuade only, and stays set", sent[5].datalinkDie === 8 && sent[6].datalinkDie === 8 && sent[7].datalinkDie === undefined && options.kept === "Hacking D8" && options.own === "8", { sent, options });

  const checks = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
o.armor=await roll('armor');o.firewall=await roll('firewall');o.ammo=await roll('ammo');o.credit=await roll('credit');
o.push=!!document.querySelector('#ts-roll-push-slot button');
document.querySelector('[data-k="arr"]').value='';row('armor').click();await w(200);o.none=id('ts-dice-detail').textContent;
`);
  const checkDice = (await log()).slice(0, 4).reverse().map((r) => r.request.check + ":" + r.request.dice.join(","));
  check("armor, Firewall less its Breach, ammo and credit roll the sheet's dice", JSON.stringify(checkDice) === JSON.stringify(["armor:8,8", "firewall:6,6,6", "ammo:8,8", "credit:6,6"]), checkDice);
  check("a check says what it means and offers no push", /damage/.test(checks.armor) && /hack/.test(checks.firewall) && /ammo die (holds|drops)/i.test(checks.ammo) && /Cred (holds|drops)/i.test(checks.credit) && !checks.push, checks);
  check("an empty box on the sheet is explained, not rolled", /no die in this box/.test(checks.none) && (await log())[0].request.check === "credit", checks);

  // When a roll or a push is not allowed (core pp.58, 225, 244, 249).
  const broken = { hp: "2", hpt0: true, hpt1: true, body: "D8", endure: "D8", fix: "D6", heal: "D8", tech: "D8" };
  const tryRolls = (edit) => dump("#edit=" + edit, PRE + `
await w(1500);
o.fix=await roll('fix');o.endure=await roll('endure');o.heal=await roll('heal');
id('ts-dice-passive').click();o.set=id('ts-dice-set').textContent;await roll('heal');o.passivePush=!!document.querySelector('#ts-roll-push-slot button');
`);
  const human = await tryRolls((await character(gm, { _v: 1, name: "Down", ht: "Human", ...broken })).edit);
  check("a Broken character can only roll ENDURE", /^Not rolled \| Broken/.test(human.fix) && /ENDURE: /.test(human.endure) && /^Not rolled/.test(human.heal), human);
  const fabricant = await tryRolls((await character(gm, { _v: 1, name: "Unit", ht: "Fabricant", ...broken })).edit);
  const [passive, high, , low] = (await log()).map((r) => r.request);
  check("a Broken Fabricant still rolls, and a skill below D8 is marked as not pushable", /FIX: /.test(fabricant.fix) && low.fabricantLowSkill === true && high.fabricantLowSkill === undefined, { fabricant, low, high });
  check("a passive roll offers no push", passive.passive === true && fabricant.set === "Passive" && !fabricant.passivePush, { fabricant, passive });

  // Talents, DRIVE, Pride and a second push (core pp.31, 63, 68, 225, 235).
  const ace = await character(gm, { _v: 1, name: "Ace", ab: "Target Practice", co: "Active", ta: "Bullseye, Calculated Shot, Educated", pd: "Best shot in Harney", body: "D6", flex: "D6", tech: "D10", cool: "D6", shoot: "D6", agility: "D6", fix: "D6", mv: "D8", vMnvr: "D10", mwa: "D8" });
  const talent = await dump("#edit=" + ace.edit, PRE + `
await w(1500);
await roll('shoot');pick('ts-dice-swap','own');await roll('shoot');await roll('mv');pick('ts-dice-thrown','mw');await roll('agility');
o.twice=null;for(let i=0;i<40&&o.twice===null;i++){await roll('fix');const b=()=>document.querySelector('#ts-roll-push-slot .ts-roll-push');if(!b())continue;b().click();await w(300);await done();if(!b()){o.twice='missing';break}o.again=b().textContent;b().click();await w(300);await done();o.twice=!!b();}
for(let i=0;i<60&&!id('ts-roll-pride');i++)await roll('agility');
o.pride=!!id('ts-roll-pride')&&/you lose your Pride/.test(id('ts-roll-push-slot').textContent);o.wordsWidth=id('ts-roll-result').offsetWidth;id('ts-roll-pride').click();await w(300);await done();o.prideText=id('ts-dice-detail').textContent;
o.used=document.querySelector('[data-k="pdx"]').classList.contains('on');o.pushAfter=!!document.querySelector('#ts-roll-push-slot button');
document.querySelector('[data-k="vMnvr"]').value='';row('mv').click();await w(200);o.noMnvr=id('ts-dice-detail').textContent;
`, { budget: 120000 });
  const made = (await log()).filter((r) => r.roller === "Ace").reverse();
  check("a talent's better attribute and its Step go into the roll", made[0].request.attribute === "tech" && made[0].request.modifier === 1 && JSON.stringify(made[0].request.dice) === "[10,6]" && made[0].label === "SHOOT (TECH by Calculated Shot, Target Practice +1)", made[0]);
  check("the skill's own attribute can be chosen", made[1].request.attribute === "flex" && JSON.stringify(made[1].request.dice) === "[6,6]", made[1]);
  check("DRIVE rolls the vehicle's Mnvr and names no attribute", made[2].label === "DRIVE" && JSON.stringify(made[2].request.dice) === "[10,8]" && made[2].request.attribute === undefined && /Mnvr die/.test(talent.noMnvr), { made: made[2], talent });
  check("a thrown weapon adds its die to AGILITY", made[3].request.accuracyDie === 8 && made[3].request.gear === true, made[3]);
  check("Educated pushes a TECH roll twice and no more", talent.again === "Push again" && talent.twice === false, talent);
  check("the result has room to read above the Pride offer", talent.wordsWidth > 200, talent);
  check("Pride re-rolls a failure with a D12, once a session, without a push", talent.pride && /with Pride: .*pride D12 = /.test(talent.prideText) && talent.used && !talent.pushAfter, talent);

  const free = await dump("#gm=" + gm, PRE + `
await w(1500);
id('ts-roll-free-btn').click();await w(300);
o.style=!id('ts-dice-style-line').offsetHeight;
id('ts-roll-free-a').value='8';
id('ts-roll-go').click();await w(300);
o.needsLabel=id('ts-dice-detail').textContent;
id('ts-roll-label').value='Security door';
id('ts-roll-go').click();await w(100);await done();
o.result=id('ts-dice-detail').textContent;o.again=id('ts-reroll').textContent;
id('ts-roll-free-close').click();o.closed=id('ts-dice').hidden;
`);
  check("a roll for an NPC needs a label, spends no Style, rolls as Referee and is hidden", /who or what/.test(free.needsLabel) && /^Security door: D8 = \d+/.test(free.result) && free.closed && free.style && /Only you can see this/.test(free.again) && (await log())[0].roller === "Referee" && (await log())[0].hidden, free);

  // Rolls logged before the mishap rule was corrected stored a mishap for any 1.
  const old = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
id('ts-roll-log-btn').click();await w(1000);
o.text=id('ts-roll-log-body').textContent;o.push=document.querySelectorAll('#ts-roll-log-body .ts-roll-push').length;
`, { head: `const f=window.fetch;window.fetch=(u,q)=>String(u).endsWith('/api/rolls')&&!(q&&q.method&&q.method!=='GET')?Promise.resolve(new Response(JSON.stringify({rolls:[{id:'x',roller:'Kade',label:'SHOOT',createdAt:1,request:{dice:[8,8],modifier:0},result:{dice:[{size:8,value:1,kind:'base'},{size:8,value:7,kind:'base'},{size:8,value:2,kind:'accuracy'}],zeroDice:false,successes:1,success:true,mishap:true,extraMishap:false,passive:false,style:0}}]}))):f(u,q)` });
  check("an entry in the old format still shows, without the wrong mishap, and can be pushed", /Kade, SHOOT: D8=1 D8=7 D8=2 \(accuracy\), 1 success/.test(old.text) && !/mishap/.test(old.text) && old.push === 1, old);

  const targets = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
const press=(el,key)=>el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
const SK=['body','flex','tech','cool','endure','force','melee','agility','shoot','stealth','datamine','fix','heal','observe','persuade','street'];
o.count=document.querySelectorAll('[data-ts-roll]').length;
o.all=SK.concat('armor','firewall','ammo','credit').every(k=>row(k));
o.drive=!!document.querySelector('[data-k="mv"]').closest('[data-ts-roll="mv"]');
const r=row('melee');
o.a11y=r.getAttribute('role')==='button'&&r.tabIndex===0&&getComputedStyle(r).cursor==='pointer'&&r.getAttribute('aria-label')==='Roll MELEE';
r.focus();o.focusStyle=getComputedStyle(r).outlineStyle;
o.dieThrough=getComputedStyle(document.querySelector('[data-k="melee"]')).pointerEvents==='none';
// A mishap marks a Condition (core p.225), and all four leave the character Broken. Over 35 rolls that can happen by chance, so clear them.
const heal=()=>{for(const k of ['bodyc','flexc','techc','coolc'])if(TSSheet.collect()[k]===true)document.querySelector('[data-k="'+k+'"]').click()};
const via=async f=>{heal();f();await done();const t=id('ts-dice-detail').textContent.split(':')[0];return t};
o.clicks=[];for(const k of SK)o.clicks.push(await via(()=>row(k).click()));
o.keys=[];for(const k of SK)o.keys.push(await via(()=>press(row(k),k.length%2?'Enter':' ')));
o.want=SK.map(k=>k.toUpperCase());
o.inside=[await via(()=>document.querySelector('[data-k="melee"]').parentElement.click()),await via(()=>document.querySelector('[data-k="meleen"]').click()),await via(()=>press(document.querySelector('[data-k="meleen"]'),'Enter'))];
o.tabs=[...document.querySelectorAll('.ts-target input,.ts-target select')].filter(f=>!f.classList.contains('tg')).every(f=>f.tabIndex===-1);
id('ts-dice-hide').click();
const t=document.querySelector('[data-k="bodyc"]'),before=t.classList.contains('on');
t.click();await w(1800);
o.toggled=t.classList.contains('on')!==before;o.rolledByToggle=!id('ts-dice-tray').hidden;o.badge=id('ts-host-status').textContent;
id('ts-mode-edit').click();await w(200);
o.editMarks=document.querySelectorAll('[data-ts-roll],.ts-target,[data-ts-tab]').length;o.editPanel=!id('ts-dice').hidden;
document.querySelector('[data-k="melee"]').closest('.sk').click();await w(300);o.editRolled=!id('ts-dice-tray').hidden;
id('ts-mode-play').click();await w(200);
o.backCount=document.querySelectorAll('[data-ts-roll]').length;o.backPanel=!id('ts-dice').hidden&&id('ts-dice-tray').hidden;
`, { budget: 120000 });
  check("Play mode makes the attributes, skills and four checks and Drive targets", targets.count === 21 && targets.all && targets.drive, targets);
  check("targets look clickable and are focusable buttons with a focus outline", targets.a11y && targets.focusStyle !== "none" && targets.dieThrough && targets.tabs, targets);
  check("every attribute and skill rolls by click", JSON.stringify(targets.clicks) === JSON.stringify(targets.want), targets);
  check("every attribute and skill rolls by Enter or Space", JSON.stringify(targets.keys) === JSON.stringify(targets.want), targets);
  check("clicking or pressing Enter inside a skill row rolls it", targets.inside && targets.inside.every((x) => x === "MELEE"), targets);
  check("the Condition toggle works in Play without rolling, and saves", targets.toggled && !targets.rolledByToggle && targets.badge === "Saved", targets);
  check("Edit mode has no targets and no panel", targets.editMarks === 0 && !targets.editPanel && !targets.editRolled, targets);
  check("switching back to Play restores the targets and an empty panel", targets.backCount === 21 && targets.backPanel, targets);

  // The 3D dice, with software WebGL: every face of every die lands on the value it is given.
  const three = await dump("#edit=" + vex.edit, PRE + `
await w(1500);
o.text=await roll('melee');
o.canvas=!!document.querySelector('#ts-dice-box canvas')&&!id('ts-dice-box').hidden;
const tray=await window.TSDiceTray.create('#ts-dice-box');
o.faces={};
for(const size of [6,8,10,12]){const want=Array.from({length:size},(_,i)=>i+1);await tray.roll(want.map(value=>({size,value,kind:'base'})));
o.faces[size]=tray.faces().map(f=>f.value).sort((a,b)=>a-b).join()===want.join()&&tray.faces().every(f=>f.size===size);}
// On slow frames many steps run at once. After each, the dice at rest (sleepState 2), up to the first that
// still moves, must be fixed in place (type 4), as they were when the throw was worked out, or the replay can end on another face.
const real=Date.now,t0=real(),stepped=tray.box.world.step;let loose=0;o.steps=0;
tray.box.world.step=dt=>{stepped.call(tray.box.world,dt);if(tray.box.animstate!=='throw')return;o.steps++;for(const {body} of tray.box.diceList){if(body.sleepState<2)break;if(body.type!==4)loose++;}};
Date.now=()=>t0+(real()-t0)*20;
for(let i=0;i<4;i++){const want=[1,2,3,4,5,6,7,8];await tray.roll(want.map(value=>({size:8,value,kind:'base'})));if(tray.faces().map(f=>f.value).join()!==want.join())loose++;}
tray.box.world.step=stepped;o.loose=loose;
// The replay must end exactly as the throw was worked out. The clock starts just below 2^47, where its rounding
// changes so much that a die sleeps twice as fast above it; then the step limit cuts throws off while dice still move.
const box=tray.box,sim=box.simulateThrow,limit=box.iterationLimit,turned=()=>JSON.stringify(box.diceList.map(({body:{position:p,quaternion:q}})=>[p.x,p.y,p.z,q.x,q.y,q.z,q.w]));let worked;
box.simulateThrow=()=>{sim.call(box);worked=turned();};
const replay=async before=>{let same=0;for(let i=0;i<4;i++){before();await tray.roll([1,2,3,4,5,6].map(value=>({size:12,value,kind:'base'})));if(turned()===worked)same++;}return same;};
o.sameClock=await replay(()=>{box.world.time=2**47-2;});
o.sameCutOff=await replay(()=>{box.iterationLimit=50;});
box.iterationLimit=limit;box.simulateThrow=sim;Date.now=real;
// Numerals: the drawn height of a 4 on its texture, times how large the die shows the texture.
await tray.roll([6,8,10,12].map(size=>({size,value:4,kind:'base'})));
o.numerals=tray.box.diceList.map(m=>{
const p=m.geometry.getAttribute('position'),u=m.geometry.getAttribute('uv'),k=m.geometry.groups.find(g=>g.materialIndex>0).start;
const scale=Math.hypot(p.getX(k)-p.getX(k+1),p.getY(k)-p.getY(k+1),p.getZ(k)-p.getZ(k+1))/Math.hypot(u.getX(k)-u.getX(k+1),u.getY(k)-u.getY(k+1));
const labels=tray.box.DiceFactory.get(m.notation.type).labels,c=m.material[labels.indexOf('4')].map.image,g=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
let rows=[],cols=[];for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(g[(y*c.width+x)*4+2]>128){rows.push(y);cols.push(x);}
const h=Math.max(...rows)-Math.min(...rows)+1,wd=Math.max(...cols)-Math.min(...cols)+1;return Math.round(scale*Math.hypot(h,wd)/c.width*10)/10;});
`, { webgl: true });
  check("with WebGL the roll shows in 3D with the same words", three.canvas && /MELEE: /.test(three.text || ""), three);
  check("every face of the D6, D8, D10 and D12 lands on the value it is given", three.faces && [6, 8, 10, 12].every((n) => three.faces[n]), three);
  check("the dice land as worked out even when frames are slow", three.steps > 0 && three.loose === 0, three);
  check("the dice land as worked out whatever the physics clock says", three.sameClock === 4, three);
  check("a throw cut off at the step limit ends as worked out", three.sameCutOff === 4, three);
  check("the numerals are the same size on every die type", three.numerals && Math.max(...three.numerals) / Math.min(...three.numerals) < 1.1, three);

  const joinPage = await dump("#join=" + join, PRE + `
await w(1500);
o.buttons=document.querySelectorAll('[data-ts-roll]').length;o.log=!!id('ts-roll-log-btn');o.panel=!!id('ts-dice');
`);
  check("a Join link alone gets no roller", joinPage.buttons === 0 && joinPage.log === false && joinPage.panel === false, joinPage);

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

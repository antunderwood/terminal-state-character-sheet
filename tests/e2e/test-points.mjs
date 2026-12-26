// Browser checks for the test points on staging (ADR 0015): node tests/e2e/test-points.mjs (needs Chrome and npm install in app/).
import { start, stop, dump, check, finish, mailbox, signIn, MAIL_VARS } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));const id=x=>document.getElementById(x);
const make=async name=>{[...id('points').querySelectorAll('button')].find(b=>b.textContent===name).click();for(let i=0;i<150&&!(location.hash&&!id('play').hidden);i++)await w(100);await w(500);o.hash=location.hash;o.name=id('name').textContent;o.notice=id('notice').textContent};`;
const page = { page: "solo" };

const { mails, close } = await mailbox();
await start({ ...MAIL_VARS, SOLO_EMAILS: "ada@example.com", TEST_POINTS: "on" });
try {
  const out = await dump("", PRE + `o.list=id('points').checkVisibility();`, page);
  check("signed out, there are no test points to press", out.list === false, out);
  await signIn("ada@example.com", mails);

  const phone = await dump("", PRE + `o.list=id('points').checkVisibility();o.fits=document.documentElement.scrollWidth<=innerWidth;`, { ...page, size: "390,844" });
  check("the list fits a phone", phone.list && phone.fits, phone);

  const job = await dump("", PRE + `await make('Job finished, debrief next');o.debrief=!!id('job').querySelector('[data-job="debrief"]');o.back=id('to-points').checkVisibility();`, page);
  check("one press opens an adventure at that point, with a way back to the list", /^#adventure=/.test(job.hash) && job.name === "Test: Job finished, debrief next" && job.debrief && job.back, job);

  const no = await dump("", PRE + `await make('A NO to accept or push');o.choice=id('log').textContent;`, page);
  check("a waiting NO can be pushed", /Push with a D8/.test(no.choice), no);

  const unlucky = await dump("", PRE + `await make('Skill roll that fails');o.sheet=document.querySelector('.member .open').getAttribute('href');`, page);
  const failed = await dump(unlucky.sheet.slice(1), `const w=ms=>new Promise(r=>setTimeout(r,ms));await w(1500);document.querySelector('[data-ts-roll="agility"]').click();await w(4000);
o.said=document.getElementById('ts-dice-out').textContent;o.push=!!document.querySelector('.ts-roll-push');o.pride=!!document.getElementById('ts-roll-pride');o.again=!!document.getElementById('ts-reroll-ask');`);
  check("on the sheet the first roll fails, and Push, Pride and Reroll are all offered", failed.push && failed.pride && failed.again, failed);

  // The press loads the Referee's page, where this runs again.
  const group = await dump("", `const w=ms=>new Promise(r=>setTimeout(r,ms));await w(500);if(!location.hash){document.querySelector('[aria-label="Make Three players at the table"]').click();await w(20000);}o.hash=location.hash;o.name=document.querySelector('#ts-gm h1')?.textContent;`);
  check("one press on the start page makes a group Campaign", /^#gm=/.test(group.hash) && /Three players/.test(group.name), group);
} finally {
  stop();
  close();
}
process.exit(finish() ? 0 : 1);

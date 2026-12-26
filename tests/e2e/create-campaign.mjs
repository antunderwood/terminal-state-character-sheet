// Browser checks for creating a Campaign from the bare address: node tests/e2e/create-campaign.mjs
// (needs Chrome and npm install in app/).
import { start, stop, dump, api, asReferee, campaign, check, finish, tokenOf } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));
const calls=[];const realFetch=window.fetch;
window.fetch=(u,i)=>{calls.push(((i&&i.method)||'GET')+' '+u);return realFetch(u,i)};
const dlg=()=>document.getElementById('ts-host-dialog');
const open=()=>!!dlg()&&dlg().open;
const btn=t=>[...document.querySelectorAll('#ts-host-dialog button')].find(b=>b.textContent===t);
const startPage=()=>!!document.getElementById('ts-start');
const newCampaign=()=>document.querySelector('#ts-start [aria-label="Create a Campaign"]').click();
const badge=()=>document.getElementById('ts-host-status');`;

await start();
try {
  // 0. Signed out, Create says what to do and opens no form.
  const refused = await dump("", PRE + `await w(500);newCampaign();await w(100);o.opened=open();o.said=document.querySelector('#ts-start [role=status]').textContent;`);
  check("signed out, Create says a Campaign needs signing in", !refused.opened && /New Campaigns need sign-in/.test(refused.said), refused);
  asReferee();

  // 1. The bare address offers to create a Campaign, and the form does it.
  const created = await dump("", PRE + `
await w(500);
o.start=startPage();o.openAtStart=open();newCampaign();
o.opened=open();o.title=open()?dlg().querySelector('h2').textContent:'';
o.hasName=!!dlg().querySelector('input');
btn('Create Campaign').click();await w(600);
o.emptyName={stillForm:!!btn('Create Campaign'),posted:calls.filter(c=>c.startsWith('POST')).length};
dlg().querySelector('input').value='  E2E created  ';
btn('Create Campaign').click();await w(1500);
const ins=[...dlg().querySelectorAll('input')];
o.links=ins.map(i=>i.value);o.title2=dlg().querySelector('h2').textContent;
o.copyButtons=[...dlg().querySelectorAll('button')].map(b=>b.textContent);
o.posted=calls.filter(c=>c.startsWith('POST'));
`);
  const gm = (created.links || []).find((l) => l.includes("#gm="));
  const join = (created.links || []).find((l) => l.includes("#join="));
  check("the bare address shows the start page, with no dialog until asked", created.start && !created.openAtStart, created);
  check("Create a Campaign opens from the start page", created.opened && /Create a Campaign/.test(created.title) && created.hasName, created);
  check("an empty name is not sent", created.emptyName && created.emptyName.stillForm && created.emptyName.posted === 0, created.emptyName);
  check("creating shows the GM link and the Join link", !!gm && !!join && /links/i.test(created.title2) && created.posted.length === 1, created);
  check("the shown links are on this site and carry fragment tokens", !!gm && gm.startsWith("http") && !gm.includes("?") && /#gm=[A-Za-z0-9_-]{20,}$/.test(gm) && /#join=[A-Za-z0-9_-]{20,}$/.test(join), { gm, join });
  check("there are Copy buttons and a way on", (created.copyButtons || []).filter((t) => /Copy/.test(t)).length >= 2 && (created.copyButtons || []).some((t) => /dashboard/i.test(t)), created.copyButtons);
  if (gm) {
    const got = await api("GET", "/api/campaign", tokenOf(gm));
    check("the new GM link works and the name was trimmed", got.status === 200 && got.body.name === "E2E created", got);
  }
  if (join) {
    const got = await api("GET", "/api/join", tokenOf(join));
    check("the new Join link works", got.status === 200 && got.body.name === "E2E created", got);
  }

  // 2. The sheet can be used on its own, and the badge brings the start page back.
  const dismissed = await dump("", PRE + `
await w(500);
newCampaign();btn('Cancel').click();await w(300);
o.dialogGone=!dlg();o.stillStart=startPage();
document.querySelector('#ts-start [aria-label="Open a blank sheet"]').click();await w(100);
o.sheet=!startPage();
o.badge=badge().textContent;
badge().click();await w(300);
o.reopened=startPage();
`);
  check("Cancel goes back to the start page, which leads to the plain sheet", dismissed.dialogGone && dismissed.stillStart && dismissed.sheet, dismissed);
  check("the not-connected badge goes back to the start page", /Not connected/.test(dismissed.badge) && dismissed.reopened, dismissed);

  // 3. With a link in the address there is no start page.
  const other = await campaign("E2E has link");
  const withLink = await dump("#gm=" + other.gm, PRE + `
await w(1200);
o.dialog=open()||startPage();o.badgeText=badge().textContent;
`);
  check("a link in the address skips the start page", withLink.dialog === false, withLink);
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

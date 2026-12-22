// Browser checks for the start page and signing in by email: node tests/e2e/sign-in.mjs
// (needs Chrome and npm install in app/). A local server stands in for Resend and keeps the emails.
import http from "node:http";
import { start, stop, dump, api, campaign, check, finish, forgetCookie, tokenOf, OWNER_KEY } from "./lib.mjs";

const mails = [];
const resend = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  mails.push(JSON.parse(Buffer.concat(chunks).toString()));
  res.writeHead(200, { "content-type": "application/json" });
  res.end('{"id":"1"}');
});
await new Promise((r) => resend.listen(8801, r));
const lastLink = () => /#signin=\S+/.exec(mails.at(-1).text)[0];

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));window.confirm=()=>true;
const $1=s=>document.querySelector(s);
const btn=(t,root)=>[...$1(root).querySelectorAll('button')].find(b=>b.textContent===t);
const listed=()=>[...document.querySelectorAll('#ts-start a.go')].map(a=>[a.getAttribute('aria-label'),a.getAttribute('href')]);`;
const KEEP = { head: `localStorage.setItem("terminal-state-sheet",'{"name":"Kept"}')` };
const SIGN_IN = PRE + `await w(300);btn('Sign in','#ts-host-dialog').click();await w(1000);`;

await start({ RESEND_API_KEY: "test", RESEND_API_URL: "http://localhost:8801" });
try {
  // 1. Signing in from the start page.
  const asked = await dump("", PRE + `
await w(300);o.text=$1('#ts-start').textContent;
$1('#ts-start .ts-signin input').value='ada@example.com';btn('Email me a sign-in link','#ts-start').click();await w(1000);
o.said=$1('#ts-start .ts-signin [role=status]').textContent;`);
  check("the start page offers sign-in, a Campaign, solo and the sheet, and tells players what to do", ["Sign in", "Run a Campaign", "Play solo", "sheet on its own", "link your GM sent"].every((t) => asked.text?.includes(t)), asked);
  check("asking for a link sends one email", /Check your inbox/.test(asked.said) && mails.length === 1, { asked, mails });
  const opened = await dump(lastLink(), PRE + `
await w(300);o.before=!$1('#ts-start');btn('Sign in','#ts-host-dialog').click();await w(1000);
o.header=$1('#ts-start header').textContent;o.hash=location.hash;o.empty=/Nothing yet/.test($1('#ts-start').textContent);
o.kept=JSON.parse(localStorage.getItem('terminal-state-sheet')||'{}').name;`, KEEP);
  check("the emailed link signs in once its button is pressed", opened.before && /ada@example\.com/.test(opened.header) && opened.hash === "" && opened.empty, opened);
  check("the sheet saved in this browser is left alone", opened.kept === "Kept", opened);
  const again = await dump(lastLink(), SIGN_IN + `o.said=$1('#ts-start [role=status]').textContent;`);
  check("a used link says so and leads to the start page", /already used/.test(again.said), again);

  // 2. A Campaign made while signed in is on the list and opens without its link.
  const made = await dump("", PRE + `
await w(300);$1('[aria-label="Create a Campaign"]').click();
$1('#ts-host-dialog input').value='E2E saved';btn('Create Campaign','#ts-host-dialog').click();await w(1500);
o.box=$1('#ts-save').textContent;o.gm=[...$1('#ts-host-dialog').querySelectorAll('input')].map(i=>i.value).find(v=>v.includes('#gm='));`);
  check("a Campaign made while signed in is saved", /Saved to ada@example\.com/.test(made.box) && !!made.gm, made);
  const home = await dump("", PRE + `await w(300);o.listed=listed();`);
  const mine = (home.listed || []).find(([name]) => name === "Open E2E saved")?.[1];
  check("the start page lists it", /^\/#campaign=/.test(mine), home);
  const dash = await dump(mine.slice(1), PRE + `
await w(500);const add=btn('Add character','#ts-gm');add.click();await w(1000);
btn('I have copied it','#ts-host-dialog').click();await w(800);btn('Open','#ts-gm').click();await w(1000);o.badge=$1('#ts-host-status').textContent;
$1('#ts-gm-back').click();await w(800);
btn('Replace GM link','#ts-gm').click();await w(800);o.link=$1('#ts-host-dialog input').value;btn('I have saved it','#ts-host-dialog').click();
o.hash=location.hash;o.home=$1('#ts-gm-home').getAttribute('href');`);
  check("it opens as the GM dashboard, characters and all", dash.badge === "Saved" && dash.home === "/", dash);
  const now = dash.link && (await api("GET", "/api/campaign", tokenOf(dash.link)));
  const old = await api("GET", "/api/campaign", tokenOf(made.gm));
  check("a lost GM link can be replaced from there", now?.status === 200 && old.status === 401 && dash.hash === mine.slice(1), { now, old, dash });

  // 3. A solo adventure is saved and opened the same way.
  const solo = await dump("", PRE + `
await w(300);o.key=!document.getElementById('key-line').hidden;
document.getElementById('new-name').value='E2E solo';document.getElementById('key').value='${OWNER_KEY}';$1('#create button').click();await w(1500);
o.name=document.getElementById('name').textContent;o.keep=document.getElementById('keep').textContent;o.notice=document.getElementById('notice').textContent;`, { page: "solo" });
  check("solo without a link takes the owner key and saves the adventure", solo.key && solo.name === "E2E solo" && /Saved to ada/.test(solo.keep) && solo.notice === "", solo);
  const home2 = await dump("", PRE + `await w(300);o.listed=listed();`);
  const adventure = (home2.listed || []).find(([name]) => name === "Open E2E solo")?.[1];
  const played = await dump(adventure.replace("/solo", ""), PRE + `
await w(300);o.name=document.getElementById('name').textContent;$1('[data-m="survival"][data-by="1"]').click();await w(1500);o.log=document.getElementById('log').textContent;o.copy=document.getElementById('copy').hidden;`, { page: "solo" });
  check("the adventure opens from the list and plays", played.name === "E2E solo" && /Survival 0 to 1/.test(played.log) && played.copy, played);

  // 4. Signed out: nothing is listed, and a saved address does not open.
  const out = await dump("", PRE + `await w(300);btn('Sign out','#ts-start').click();await w(800);o.text=$1('#ts-start').textContent;o.listed=listed();`);
  check("signing out clears the list", /signed out/.test(out.text) && !/E2E saved/.test(out.text) && out.listed.length === 1, out);
  const shut = await dump(mine.slice(1), PRE + `await w(500);o.text=$1('#ts-start').textContent;o.gm=!!$1('#ts-gm');`);
  check("a saved Campaign's address needs signing in", /Sign in with the address/.test(shut.text) && !shut.gm, shut);

  // 5. A GM who is not signed in saves an older Campaign from its dashboard.
  const { gm } = await campaign("E2E older");
  await dump("#gm=" + gm, PRE + `await w(500);$1('#ts-save input').value='bob@example.com';btn('Email me a sign-in link','#ts-save').click();await w(1000);`);
  const saved = await dump(lastLink(), SIGN_IN + `o.listed=listed();`);
  check("signing in from the dashboard saves that Campaign", (saved.listed || []).some(([name]) => name === "Open E2E older"), saved);
} finally {
  stop();
  resend.close();
}

// 6. Without a Resend key there is no sign-in form, and the dashboard says to keep the link.
forgetCookie();
await start({ RESEND_API_KEY: "" });
try {
  const { gm } = await campaign("E2E no email");
  const home = await dump("", PRE + `await w(300);o.form=!!$1('.ts-signin');o.create=!!$1('[aria-label="Create a Campaign"]');`);
  const dash = await dump("#gm=" + gm, PRE + `await w(500);o.text=$1('#ts-save').textContent;`);
  check("a site without email set up offers no sign-in", !home.form && home.create && /not set up/.test(dash.text), { home, dash });
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

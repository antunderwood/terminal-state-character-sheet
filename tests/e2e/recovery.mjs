// Browser checks for GM link recovery by email: node tests/e2e/recovery.mjs
// (needs Chrome and npm install in app/). A local server stands in for Resend and keeps the emails.
import http from "node:http";
import { start, stop, dump, api, campaign, check, finish, tokenOf } from "./lib.mjs";

const mails = [];
const resend = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  mails.push(JSON.parse(Buffer.concat(chunks).toString()));
  res.writeHead(200, { "content-type": "application/json" });
  res.end('{"id":"1"}');
});
await new Promise((r) => resend.listen(8801, r));
const hashIn = (mail) => /#(?:confirm|recover)=\S+/.exec(mail.text)[0];

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));window.confirm=()=>true;
const dlg=()=>document.getElementById('ts-host-dialog');
const btn=(t,root)=>[...(root||dlg()).querySelectorAll('button')].find(b=>b.textContent===t);
const alertText=()=>[...dlg().querySelectorAll('[role=alert]')].map(e=>e.textContent).join('');`;

await start({ RESEND_API_KEY: "test", RESEND_API_URL: "http://localhost:8801" });
try {
  // 1. A new Campaign offers a recovery email beside its links.
  const made = await dump("", PRE + `
await w(500);
dlg().querySelector('input').value='E2E recovery';btn('Create Campaign').click();await w(1500);
o.box=!!dlg().querySelector('#ts-recovery input[type=email]');
o.gm=[...dlg().querySelectorAll('input')].map(i=>i.value).find(v=>v.includes('#gm='));
`);
  check("the new Campaign's links come with a recovery email box", made.box && !!made.gm, made);
  const gm = tokenOf(made.gm);

  // 2. The GM saves an address on the dashboard and confirms it from the email.
  const saved = await dump("#gm=" + gm, PRE + `
await w(1200);
const box=document.getElementById('ts-recovery');
box.querySelector('input').value='ada@example.com';btn('Send confirmation email',box).click();await w(1200);
o.state=box.querySelector('[role=status]').textContent;
`);
  check("saving an address sends one confirmation and says it is waiting", /a\*\*\*@example\.com/.test(saved.state) && mails.length === 1, { saved, mails });
  const confirmed = await dump(hashIn(mails[0]), PRE + `
await w(500);o.before=alertText();btn('Confirm this address').click();await w(1000);o.after=alertText();o.hash=location.hash;
`, { head: `localStorage.setItem("terminal-state-sheet",'{"name":"Kept"}')` });
  check("nothing is confirmed until the button is pressed", confirmed.before === "" && /Confirmed/.test(confirmed.after) && confirmed.hash === "", confirmed);
  const dash = await dump("#gm=" + gm, PRE + `await w(1200);o.state=document.querySelector('#ts-recovery [role=status]').textContent;`);
  check("the dashboard shows the confirmed address, masked", /a\*\*\*@example\.com can be used/.test(dash.state), dash);

  // 3. The lost link: ask, open the email, make a new GM link.
  const asked = await dump("", PRE + `
await w(500);btn('Lost your GM link?').click();await w(200);
dlg().querySelector('input').value='ada@example.com';btn('Send the email').click();await w(1200);o.said=alertText();
`);
  check("asking for the email says it is on its way if known", /If that address is saved/.test(asked.said) && mails.length === 2, { asked, mails });
  const recovered = await dump(hashIn(mails[1]), PRE + `
await w(500);btn('Continue').click();await w(1000);
o.names=[...dlg().querySelectorAll('h3')].map(e=>e.textContent);
btn('New GM link').click();await w(1000);
o.link=dlg().querySelector('input').value;
o.kept=JSON.parse(localStorage.getItem('terminal-state-sheet')||'{}').name;
`, { head: `localStorage.setItem("terminal-state-sheet",'{"name":"Kept"}')` });
  check("the Campaign is listed and a new GM link is shown", recovered.names?.[0] === "E2E recovery" && /#gm=/.test(recovered.link), recovered);
  check("the sheet saved in this browser is left alone", recovered.kept === "Kept", recovered);
  if (recovered.link) {
    const now = await api("GET", "/api/campaign", tokenOf(recovered.link));
    const old = await api("GET", "/api/campaign", gm);
    check("the new GM link works and the old one does not", now.status === 200 && old.status === 401, { now, old });
  }
  const again = await dump(hashIn(mails[1]), PRE + `
await w(500);btn('Continue').click();await w(1000);o.said=alertText();btn('Ask for a new link').click();await w(300);o.title=dlg().querySelector('h2').textContent;
`);
  check("a used link says so and offers another", /already used/.test(again.said) && /Lost your GM link/.test(again.title), again);
} finally {
  stop();
  resend.close();
}

// 4. Without a Resend key the page says recovery is not available, and offers no form.
await start({ RESEND_API_KEY: "" });
try {
  const { gm } = await campaign("E2E no email");
  const off = await dump("#gm=" + gm, PRE + `await w(1200);const b=document.getElementById('ts-recovery');o.state=b.querySelector('[role=status]').textContent;o.form=getComputedStyle(b.querySelector('input')).display!=='none';`);
  check("a site without email set up says so", /not set up/.test(off.state) && off.form === false, off);
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

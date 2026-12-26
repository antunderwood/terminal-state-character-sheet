// Browser checks for the start page and signing in by email: node tests/e2e/sign-in.mjs
// (needs Chrome and npm install in app/).
import { start, stop, dump, api, campaign, check, finish, forgetCookie, mailbox, tokenOf, MAIL_VARS } from "./lib.mjs";

const { mails, close } = await mailbox();
const lastLink = () => /#signin=\S+/.exec(mails.at(-1).text)[0];

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));window.confirm=()=>true;
const $1=s=>document.querySelector(s);
const btn=(t,root)=>[...$1(root).querySelectorAll('button')].find(b=>b.textContent===t);
const listed=()=>[...document.querySelectorAll('#ts-start a.go')].map(a=>[a.getAttribute('aria-label'),a.getAttribute('href')]);`;
const KEEP = { head: `localStorage.setItem("terminal-state-sheet",'{"name":"Kept"}')` };
const SIGN_IN = PRE + `await w(300);btn('Sign in','#ts-host-dialog').click();await w(1000);`;

await start({ ...MAIL_VARS, SOLO_EMAILS: "ada@example.com" });
try {
  // 1. Signing in from the start page.
  const asked = await dump("", PRE + `
await w(300);o.text=$1('#ts-start').textContent;
$1('#ts-start .ts-signin input').value='ada@example.com';btn('Email me a sign-in link','#ts-start').click();await w(1000);
o.said=$1('#ts-start .ts-signin [role=status]').textContent;`);
  check("the start page offers sign-in, a Campaign, solo and the sheet, and tells players what to do", ["Sign in", "Run a Campaign", "Play solo", "sheet on its own", "link your Referee sent"].every((t) => asked.text?.includes(t)), asked);
  check("asking for a link sends one email", /Check your inbox/.test(asked.said) && mails.length === 1, { asked, mails });
  const opened = await dump(lastLink(), PRE + `
await w(300);o.before=!$1('#ts-start');btn('Sign in','#ts-host-dialog').click();await w(1000);
o.header=$1('#ts-start header').textContent;o.hash=location.hash;o.empty=/Your campaignsNothing here yet/.test($1('#ts-start').textContent)&&/Your charactersNew character/.test($1('#ts-start').textContent);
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
  check("a Campaign made while signed in is saved", /is in your campaigns.*ada@example\.com/.test(made.box) && !!made.gm, made);
  const home = await dump("", PRE + `await w(300);o.listed=listed();`);
  const mine = (home.listed || []).find(([name]) => name === "Open E2E saved")?.[1];
  check("the start page lists it", /^\/#campaign=/.test(mine), home);
  const dash = await dump(mine.slice(1), PRE + `
await w(500);const add=btn('Add character','#ts-gm');add.click();await w(1000);
btn('I have copied it','#ts-host-dialog').click();await w(800);btn('Open','#ts-gm').click();await w(1000);o.badge=$1('#ts-host-status').textContent;
$1('#ts-gm-back').click();await w(800);
btn('Replace Referee link','#ts-gm').click();await w(800);o.link=$1('#ts-host-dialog input').value;btn('I have saved it','#ts-host-dialog').click();
o.hash=location.hash;o.home=$1('#ts-gm-home').getAttribute('href');`);
  check("it opens as the GM dashboard, characters and all", dash.badge === "Saved" && dash.home === "/", dash);
  const now = dash.link && (await api("GET", "/api/campaign", tokenOf(dash.link)));
  const old = await api("GET", "/api/campaign", tokenOf(made.gm));
  check("a lost GM link can be replaced from there", now?.status === 200 && old.status === 401 && dash.hash === mine.slice(1), { now, old, dash });

  // 3. A solo adventure is saved and opened the same way.
  const solo = await dump("", PRE + `
await w(300);
document.getElementById('new-name').value='E2E solo';$1('#create button').click();await w(1500);
o.name=document.getElementById('name').textContent;o.keep=document.getElementById('keep').textContent;o.notice=document.getElementById('notice').textContent;`, { page: "solo" });
  check("solo without a link starts an adventure and saves it", solo.name === "E2E solo" && /is in your campaigns/.test(solo.keep) && solo.notice === "", solo);
  const home2 = await dump("", PRE + `await w(300);o.listed=listed();`);
  const adventure = (home2.listed || []).find(([name]) => name === "Open E2E solo")?.[1];
  const played = await dump(adventure.replace("/solo", ""), PRE + `
await w(300);o.name=document.getElementById('name').textContent;$1('[data-m="survival"][data-by="1"]').click();await w(1500);o.log=document.getElementById('log').textContent;o.copy=document.getElementById('copy').hidden;`, { page: "solo" });
  check("the adventure opens from the list and plays", played.name === "E2E solo" && /Survival 0 to 1/.test(played.log) && played.copy, played);

  // 4. Characters: listed for the address, and imported from the group into the solo adventure and back.
  const cast = await dump(mine.slice(1), PRE + `
await w(500);const n=$1('[data-label="Name"]');o.before=n&&n.textContent;
$1('#ts-gm-own').click();await w(500);o.none=$1('#ts-pick').textContent;btn('Cancel','#ts-pick').click();
$1('#ts-gm').querySelector('button[aria-label^="Open "]').click();await w(1000);$1('[data-k=name]').value='<b>Vesper</b>';$1('#ts-mode button').click();
$1('[data-k=name]').dispatchEvent(new Event('input',{bubbles:true}));$1('[data-k=name]').dispatchEvent(new Event('change',{bubbles:true}));await w(2000);o.badge=$1('#ts-host-status').textContent;`);
  check("with no characters elsewhere the import dialog says what it would list", /Nothing to import yet/.test(cast.none) && cast.badge === "Saved", cast);
  const toSolo = await dump(adventure.replace("/solo", ""), PRE + `
await w(500);$1('#crew-own').click();await w(500);o.dialog=$1('#ts-pick').innerText;o.html=$1('#ts-pick ul').innerHTML;
btn('Import','#ts-pick').click();await w(1000);o.gone=!$1('#ts-pick');o.members=document.getElementById('members').textContent;o.said=document.getElementById('crew-said').textContent;`, { page: "solo" });
  check("the solo page imports a character from the group Campaign", /E2E saved/.test(toSolo.dialog) && /makes a copy/.test(toSolo.dialog) && !/<b><b>/.test(toSolo.html) && toSolo.gone && /<b>Vesper<\/b>/.test(toSolo.members) && toSolo.said === "", toSolo);
  const toGroup = await dump(mine.slice(1), PRE + `
await w(500);$1('#ts-gm-own').click();await w(500);o.dialog=$1('#ts-pick').textContent;btn('Import','#ts-pick').click();await w(1000);
o.link=$1('#ts-host-dialog input').value;btn('I have copied it','#ts-host-dialog').click();await w(1000);o.rows=document.querySelectorAll('#ts-gm tr').length;`);
  check("the dashboard imports a character from the solo adventure", /E2E solo \(solo\)/.test(toGroup.dialog) && /#edit=/.test(toGroup.link) && toGroup.rows === 3, toGroup);
  const people = await dump("", PRE + `await w(500);o.text=$1('#ts-characters').textContent;o.links=[...document.querySelectorAll('#ts-characters a.go')].map(a=>a.getAttribute('href'));`);
  check("the start page lists every character and where it is", people.links?.length === 3 && /E2E saved/.test(people.text) && /E2E solo \(solo\)/.test(people.text), people);
  const openers = [people.links?.find((l) => /^\/#campaign=/.test(l)), people.links?.find((l) => /^\/#id=/.test(l))];
  const direct = await dump(openers[0].slice(1), PRE + `await w(1500);o.name=$1('[data-k=name]').value;o.badge=$1('#ts-host-status').textContent;o.hash=location.hash;$1('#ts-gm-back').click();await w(1000);o.rows=document.querySelectorAll('#ts-gm tr').length;`);
  check("opening a group character leads to its sheet, and back to the Roster", direct.name === "<b>Vesper</b>" && direct.badge === "Saved" && direct.hash === mine.slice(1) && direct.rows === 3, direct);
  const crewed = await dump(openers[1].slice(1), PRE + `await w(1500);o.name=$1('[data-k=name]').value;`);
  check("opening a solo character leads to its sheet", crewed.name === "<b>Vesper</b>", crewed);
  const other = await campaign("E2E elsewhere");
  const joined = await dump("#join=" + other.join, PRE + `
await w(800);$1('#ts-join-own').click();await w(500);btn('Import','#ts-pick').click();await w(1000);o.link=$1('#ts-host-dialog input').value;
btn('I have saved it, open my character','#ts-host-dialog').click();await w(1500);o.name=$1('[data-k=name]').value;o.badge=$1('#ts-host-status').textContent;`);
  check("a signed-in player joins someone else's Campaign with a copy", /#edit=/.test(joined.link) && joined.name === "<b>Vesper</b>" && joined.badge === "Saved", joined);
  const small = await dump("", PRE + `
const f=document.createElement('iframe');f.style.cssText='position:fixed;top:0;left:0;z-index:99;border:0;width:320px;height:600px';f.src='${mine}';document.body.appendChild(f);await w(2500);
const d=f.contentDocument;d.getElementById('ts-gm-own').click();await w(1000);const b=d.getElementById('ts-pick').getBoundingClientRect();o.left=b.left;o.right=b.right;o.wide=d.getElementById('ts-pick').scrollWidth-d.getElementById('ts-pick').clientWidth;o.rows=d.querySelectorAll('#ts-pick li').length;`);
  check("the import dialog fits a phone", small.rows === 1 && small.left >= 0 && small.right <= 320 && small.wide <= 0, small);

  // 5. A new character of one's own, from the start page: built outside any Campaign, then used in one.
  // The new address reloads the page, and this code runs again there.
  const built = await dump("", PRE + `
await w(500);if(!location.hash){$1('[aria-label="Create a new character"]').click();await w(5000);}
o.builder=document.body.classList.contains('bo');o.hash=location.hash;o.edit=$1('#ts-mode-edit').getAttribute('aria-pressed');
const n=$1('[data-k=name]');n.value='Nova';n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));await w(2000);
o.badge=$1('#ts-host-status').textContent;o.back=$1('#ts-to-journal').textContent;o.myLink=!!$1('#ts-mylink-btn');o.recent=localStorage.getItem('ts-recent');`);
  check("New character opens its own sheet with the builder started, once, and the character saves", built.builder && built.edit === "true" && /^#mine=[\w-]+$/.test(built.hash) && built.badge === "Saved", built);
  check("its way back is the start page, with no link to keep", /Back to start page/.test(built.back) && !built.myLink && !/Nova/.test(built.recent ?? ""), built);
  const mineList = await dump("", PRE + `
await w(500);const rows=()=>[...document.querySelectorAll('#ts-characters li')].map(l=>l.textContent);o.rows=rows();o.camps=document.querySelectorAll('#ts-start a.go[href^="/#campaign="]:not([href*=character])').length;
$1('[aria-label="Delete Nova"]').click();await w(600);o.gone=rows()[1];$1('[aria-label="Put back Nova"]').click();await w(600);o.back=rows()[1];`);
  check("the start page lists it, not in a campaign, and can delete it and put it back", /Nova.*Not in a campaign/.test(mineList.rows?.[1]) && mineList.camps === 1 && /Deleted/.test(mineList.gone) && /Nova.*Open/.test(mineList.back), mineList);
  const used = await dump(mine.slice(1), PRE + `
await w(500);$1('#ts-gm-own').click();await w(500);$1('[aria-label="Import Nova"]').click();await w(1000);btn('I have copied it','#ts-host-dialog').click();await w(1000);o.roster=$1('#ts-gm table').textContent;`);
  check("it can be imported into a Campaign", /Nova/.test(used.roster), used);
  const lost = await dump("#mine=nobody", PRE + `await w(1000);o.text=$1('#ts-host-dialog').textContent;`);
  check("a character that is not there leads to the start page", /Sign in on the start page/.test(lost.text) && /Go to the start page/.test(lost.text), lost);

  // 6. Tidying the list: archive and delete, both undone from the page.
  const tidy = await dump("", PRE + `
let asked='';window.confirm=t=>{asked=t;return true};const say=()=>$1('#ts-start [role=status]').textContent;const secs=()=>[...document.querySelectorAll('#ts-campaigns details')].map(d=>d.textContent);
const press=async l=>{$1('[aria-label="'+l+'"]').click();await w(800)};const main=()=>$1('#ts-campaigns ul')?.textContent;
await w(500);await press('Archive E2E solo');o.archived=[say(),main(),secs()];o.people=$1('#ts-characters ul').textContent;
await press('Unarchive E2E solo');o.unarchived=[main(),secs().length];
await press('Delete E2E saved');o.asked=asked;o.deleted=[say(),main(),secs()];o.titles=document.querySelectorAll('#ts-start h1').length;
await press('Put back E2E saved');o.back=[main(),secs().length];
window.confirm=()=>false;await press('Delete E2E saved');o.kept=main();`);
  check("archiving moves an adventure out of the list, with its characters, and back", /is archived/.test(tidy.archived?.[0]) && !/E2E solo/.test(tidy.archived[1]) && /Archived \(1\).*E2E solo/.test(tidy.archived[2][0]) && !/E2E solo/.test(tidy.people) && /E2E solo/.test(tidy.unarchived[0]) && tidy.unarchived[1] === 0, tidy);
  check("deleting warns about the players, and can be undone", /its 3 characters/.test(tidy.asked) && /players can no longer open/.test(tidy.asked) && !/E2E saved/.test(tidy.deleted[1]) && /30 days left/.test(tidy.deleted[2][0]) && /E2E saved/.test(tidy.back[0]) && tidy.back[1] === 0 && tidy.titles === 1, tidy);
  check("saying no deletes nothing", /E2E saved/.test(tidy.kept), tidy);

  // 7. A character's campaign is a link, and the character goes from there to a new adventure and on to another Campaign.
  const placed = await dump("", PRE + `
const people=()=>[...document.querySelectorAll('#ts-characters li')].map(l=>l.textContent),say=()=>$1('#ts-start [role=status]').textContent;
const pick=t=>{const s=$1('#ts-pick select');s.selectedIndex=[...s.options].findIndex(x=>x.textContent===t);s.dispatchEvent(new Event('change'))};
const open=async l=>{$1('[aria-label="'+l+'"]').click();await w(100)},go=async t=>{btn(t,'#ts-pick').click();await w(1500)};
await w(600);o.links=[...document.querySelectorAll('#ts-characters small a')].map(a=>[a.textContent,a.getAttribute('href')]);
await open('Copy or move Nova');o.options=[...$1('#ts-pick select').options].map(x=>x.textContent);pick('A new solo adventure');o.about=$1('#ts-pick').innerText;
$1('#ts-pick input[type=text]').value='E2E new';await go('Copy');o.copied=[say(),people()];
await open('Copy or move Nova from E2E new');pick('E2E saved');$1('#ts-pick label:nth-of-type(4) input').click();o.moveAbout=$1('#ts-pick').innerText;await go('Move');o.moved=[say(),people()];`);
  check("a character's campaign is a link to it", placed.links?.some(([t, h]) => t === "E2E saved" && h === mine) && placed.links.some(([t, h]) => t === "E2E solo" && h === adventure), placed);
  check("a character is copied to a new solo adventure", placed.options?.includes("E2E solo (solo)") && !placed.options.some((t) => /not in a campaign/.test(t)) && /Later changes to one/.test(placed.about) && /Nova is copied to E2E new/.test(placed.copied[0]) && placed.copied[1].some((t) => /Nova.*In E2E new \(solo\)/.test(t)) && placed.copied[1].some((t) => /Nova.*Not in a campaign/.test(t)), placed);
  check("and moved from there to a Campaign", /story keeps/.test(placed.moveAbout) && /Nova is moved to E2E saved/.test(placed.moved?.[0]) && !placed.moved[1].some((t) => /E2E new/.test(t)) && placed.moved[1].filter((t) => /Nova.*In E2E saved/.test(t)).length === 2, placed);

  // 8. Names can be changed from the list, the dashboard and the adventure.
  const RENAME = (to) => `$1('#ts-pick input[type=text]').value='${to}';btn('Save','#ts-pick').click();await w(1200);`;
  const edited = await dump("", PRE + `await w(500);$1('[aria-label="Edit E2E saved"]').click();$1('#ts-pick input[type=checkbox]').click();${RENAME("E2E list")}
o.said=$1('#ts-start [role=status]').textContent;$1('[aria-label="Edit E2E list"]').click();o.party=$1('#ts-pick input[type=checkbox]').checked;`);
  check("a Campaign's name and party view are edited from the list", /E2E saved is now called E2E list/.test(edited.said) && edited.party === true, edited);
  const dashName = await dump(mine.slice(1), PRE + `await w(800);o.party=$1('#ts-gm-party').checked;$1('#ts-gm-rename').click();${RENAME("E2E saved")}o.name=$1('#ts-gm h1').textContent;`);
  check("and its name from the dashboard", dashName.name === "E2E saved" && dashName.party === true, dashName);
  const soloName = await dump(adventure.replace("/solo", ""), PRE + `await w(500);$1('#rename').click();${RENAME("E2E renamed")}o.name=[$1('#name').textContent,$1('#title').textContent,document.title];$1('#rename').click();${RENAME("E2E solo")}`, { page: "solo" });
  check("and an adventure's from its page", soloName.name?.every((n) => n === "E2E renamed"), soloName);

  const narrow = await dump("", PRE + `
if(top!==window)return;const f=document.createElement('iframe');f.style.cssText='position:fixed;top:0;left:0;z-index:99;border:0;width:320px;height:600px';f.src='/?phone';document.body.appendChild(f);await w(2500);
const d=f.contentDocument;o.rows=[...d.querySelectorAll('#ts-campaigns li,#ts-characters li:not(:first-child)')].map(l=>new Set([...l.children].slice(1).map(b=>Math.round(b.getBoundingClientRect().top))).size);o.width=d.getElementById('ts-start').scrollWidth;`);
  check("on a phone a row's buttons are on one line", narrow.rows?.length === 9 && narrow.rows.every((n) => n === 1) && narrow.width <= 320, narrow);

  // 9. Signed out: nothing is listed, and a saved address does not open.
  const out = await dump("", PRE + `await w(300);btn('Sign out','#ts-start').click();await w(800);o.text=$1('#ts-start').textContent;o.listed=listed();o.people=$1('#ts-characters').textContent;`);
  check("signing out clears the list", /signed out/.test(out.text) && !/E2E saved/.test(out.text) && out.listed.length === 1 && out.people === "", out);
  const shut = await dump(mine.slice(1), PRE + `await w(500);o.text=$1('#ts-start').textContent;o.gm=!!$1('#ts-gm');`);
  check("a saved Campaign's address needs signing in", /Sign in, then open the Campaign/.test(shut.text) && !shut.gm, shut);

  // 10. A GM who is not signed in saves an older Campaign from its dashboard.
  const { gm } = await campaign("E2E older");
  await dump("#gm=" + gm, PRE + `await w(500);$1('#ts-save input').value='bob@example.com';btn('Email me a sign-in link','#ts-save').click();await w(1000);`);
  const saved = await dump(lastLink(), SIGN_IN + `o.listed=listed();`);
  check("signing in from the dashboard saves that Campaign", (saved.listed || []).some(([name]) => name === "Open E2E older"), saved);
  const uninvited = await dump("", PRE + `await w(300);o.text=document.getElementById('notice').textContent;o.form=!document.getElementById('create').hidden;`, { page: "solo" });
  const refused = await dump("", PRE + `await w(300);$1('[aria-label="Create a Campaign"]').click();await w(100);o.form=!!$1('#ts-host-dialog');o.said=$1('#ts-start [role=status]').textContent;o.open=listed().map(l=>l[0]);`);
  check("nor create a Campaign, is told what to do, and keeps the Campaign it has", !refused.form && /bob@example\.com is not on the list of Referees\. Ask whoever runs this site/.test(refused.said) && refused.open.includes("Open E2E older"), refused);
  check("an address that is not on the list cannot start a solo adventure", /bob@example\.com is not on the list/.test(uninvited.text) && !uninvited.form, uninvited);
} finally {
  stop();
  close();
}

// 11. Without a Resend key there is no sign-in form, and the dashboard says to keep the link.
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

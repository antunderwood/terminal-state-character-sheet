// Browser checks for the solo page: node tests/e2e/solo.mjs (needs Chrome and npm install in app/).
import { start, stop, dump, check, finish, OWNER_KEY } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));
const id=x=>document.getElementById(x);
const settled=async()=>{for(let i=0;i<150;i++){await w(100);if(id('said').textContent!=='Rolling'&&!id('keywords').disabled)break}};
const pick=c=>{const r=document.querySelector('[value="'+c+'"]');r.checked=true;r.dispatchEvent(new Event('change',{bubbles:true}))};
const own=on=>{if(id('own').checked!==on)id('own').click()};
const ask=async(q,c,...faces)=>{own(faces.length>0);id('question').value=q;pick(c);[...id('typed').querySelectorAll('input')].forEach((x,i)=>x.value=faces[i]);id('go').click();await w(50);await settled()};
const act=async(what,face)=>{const x=id('choice').querySelector('input');if(x)x.value=face;id('choice').querySelector('[data-do="'+what+'"]').click();await w(50);await settled()};
const newest=()=>id('log').firstElementChild.textContent;
const meter=async(m,by,n)=>{for(let i=0;i<n;i++)document.querySelector('[data-m="'+m+'"][data-by="'+by+'"]').click();await w(1500)};
`;
const page = { page: "solo" };

await start();
try {
  const none = await dump("", PRE + `o.text=id('notice').textContent;o.play=id('play').hidden;`, page);
  check("without a link the page says what is needed", /adventure link/.test(none.text) && none.play, none);
  const wrong = await dump("#owner=nope", PRE + `id('new-name').value='x';document.querySelector('#create button').click();await w(1000);o.text=id('notice').textContent;`, page);
  check("a wrong owner key is refused", /does not work/.test(wrong.text), wrong);

  const made = await dump("#owner=" + OWNER_KEY, PRE + `
id('new-name').value='<b>Hollows</b>';document.querySelector('#create button').click();await w(1500);
o.hash=location.hash;o.name=id('name').textContent;o.note=id('notice').textContent;o.play=!id('play').hidden;`, page);
  check("the owner link creates an adventure and opens it", /^#adventure=/.test(made.hash) && made.name === "<b>Hollows</b>" && /Bookmark/.test(made.note) && made.play, made);

  const failed = await dump(made.hash, PRE + `o.text=id('notice').textContent;o.button=!id('retry').hidden;id('retry').click();await w(1000);o.play=!id('play').hidden;o.gone=id('retry').hidden;o.begin=!id('begin').hidden;`,
    { ...page, head: `const real=fetch;let first=true;window.fetch=(...a)=>{if(first){first=false;return Promise.reject(new Error("offline"))}return real(...a)};` });
  check("a failed load can be tried again", /No connection/.test(failed.text) && failed.button && failed.play && failed.gone, failed);
  check("a new adventure says how to begin", failed.begin, failed);

  const asked = await dump(made.hash, PRE + `
await meter('surveillance',1,3);o.meters=newest();o.means=id('surveillance-is').textContent;
await ask('Is the line on schedule?','likely',3);
o.open=newest();o.goLocked=id('go').disabled;o.choice=id('choice').textContent;
await act('accept');o.accepted=newest();o.afterAccept=id('choice').hidden;
await ask('is the line on schedule','likely',9);o.repeat=id('again').textContent;
id('changed').click();await w(50);await settled();o.changed=newest();
await ask('Do the permits hold up?','unlikely',4);await act('push',1);o.pushed=newest();o.level=id('surveillance').textContent;
await ask('Is my ride there?','near-certain',2,9);o.near=newest();o.nearChoice=id('choice').hidden;
await ask('Is there another way out?','very-unlikely',2);o.very=newest();o.veryChoice=id('choice').hidden;
`, page);
  check("several meter clicks are one entry, and level 3 says what it does", /Surveillance 0 to 3/.test(asked.meters) && /TECH and COOL 1 Step down/.test(asked.means), asked);
  check("a NO waits for accept or push, and asking is locked until then", /NO/.test(asked.open) && /Waiting/.test(asked.open) && asked.goLocked && /Push with a D10/.test(asked.choice) && !/twist/.test(asked.open), asked);
  check("accepting it checks the twist", /Surveillance twist, D10 = \d+/.test(asked.accepted) && asked.afterAccept, asked);
  check("the same question is stopped, and can be asked when the situation changed", /already asked/.test(asked.repeat) && /YES/.test(asked.changed), asked);
  check("a pushed 1 is NO, AND and raises the meter", /NO, AND/.test(asked.pushed) && /Surveillance \+1/.test(asked.pushed) && asked.level === "4", asked);
  check("Near Certain reads the higher die", /YES/.test(asked.near) && /D12 = 2, D12 = 9/.test(asked.near) && asked.nearChoice, asked);
  check("a Very Unlikely NO offers no push", /NO/.test(asked.very) && asked.veryChoice, asked);

  const more = await dump(made.hash, PRE + `
o.framing=/YES is good for you/.test(document.querySelector('[for="question"]').textContent);o.kept=id('log').children.length;o.strangerShown=!id('stranger-line').hidden;
own(false);id('question').value='Does the guard let me pass?';pick('even');id('stranger').click();id('go').click();await w(50);await settled();o.stranger=newest();
if(!id('choice').hidden)await act('accept');
id('question').value='What does the fixer want?';id('question').dispatchEvent(new Event('input',{bubbles:true}));o.hint=!id('open-question').hidden;
id('keywords').click();await w(50);await settled();o.words=newest();
id('log').querySelector('button').click();await w(50);await settled();o.second=newest();o.buttons=id('log').querySelectorAll('button').length;
`, page);
  check("the page asks for questions where YES is good for the player", more.framing, more);
  check("the log is still there after coming back", more.kept === 6, more);
  check("at surveillance 4 a stranger question is one die lower", more.strangerShown && /D8 = \d/.test(more.stranger) && /one die lower/.test(more.stranger), more);
  check("an open question points to keywords", more.hint, more);
  check("a keyword search gives two words, and one more search only", /\?.+ \/ .+D66 = /.test(more.words) && /Second and last/.test(more.second) && more.buttons === 0, more);

  const phone = await dump(made.hash, PRE + `
const seen=()=>{const r=id('tray').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight};
o.begin=!id('begin').hidden;
await ask('Is the stairwell clear?','even',9);o.yes=seen();scrollTo(0,0);o.before=seen();
await ask('Is the roof clear?','even',5);o.no=seen()&&!id('choice').hidden;await act('accept');o.top=id('tray').getBoundingClientRect().top;o.high=innerHeight;`, { ...page, size: "390,844" });
  check("on a phone the answer and its choices scroll into view", !phone.before && phone.yes && phone.no, phone);
  check("the opening steps go once there is something in the log", !phone.begin, phone);

  const threeD = await dump(made.hash, PRE + `
await ask('Is it dry?','likely',11);await w(200);o.said=id('said').textContent;o.box=!id('box').hidden&&!!id('box').querySelector('canvas');`, { ...page, webgl: true });
  check("with WebGL the dice show in 3D", threeD.said === "YES, AND" && threeD.box, threeD);
} finally {
  stop();
}
process.exit(finish() ? 0 : 1);

// Browser checks for the solo page: node tests/e2e/solo.mjs (needs Chrome and npm install in app/).
import { start, stop, dump, check, finish, mailbox, signIn, MAIL_VARS } from "./lib.mjs";

const PRE = `const w=ms=>new Promise(r=>setTimeout(r,ms));
const id=x=>document.getElementById(x);
const settled=async()=>{for(let i=0;i<150;i++){await w(100);if(id('said').textContent!=='Rolling'&&!id('keywords').disabled)break}};
const pick=c=>{const r=document.querySelector('[value="'+c+'"]');r.checked=true;r.dispatchEvent(new Event('change',{bubbles:true}))};
const own=on=>{if(id('own').checked!==on)id('own').click()};
const ask=async(q,c,...faces)=>{own(faces.length>0);id('question').value=q;pick(c);[...id('typed').querySelectorAll('input')].forEach((x,i)=>x.value=faces[i]);id('go').click();await w(50);await settled()};
const act=async(what,face)=>{const x=id('choice').querySelector('input');if(x)x.value=face;id('choice').querySelector('[data-do="'+what+'"]').click();await w(50);await settled()};
const cards=()=>[...id('log').querySelectorAll('.card,.move,.scene')];
const newest=()=>cards().at(-1).textContent;
const type=t=>{document.querySelector('.ProseMirror').focus();document.execCommand('insertText',false,t)};
const token=()=>location.hash.replace('#adventure=','');
const server=async(m,p,b)=>(await fetch('/api/solo'+p,{method:m,headers:{'x-link-token':token()},body:b&&JSON.stringify(b)})).json();
const words=n=>JSON.stringify(n.content);
const meter=async(m,by,n)=>{for(let i=0;i<n;i++)document.querySelector('[data-m="'+m+'"][data-by="'+by+'"]').click();await w(1500)};
`;
const page = { page: "solo" };

const { mails, close } = await mailbox();
await start({ ...MAIL_VARS, SOLO_EMAILS: "ada@example.com" });
try {
  const none = await dump("", PRE + `o.text=id('notice').textContent;o.play=id('play').hidden;o.create=id('create').hidden;o.form=!!document.querySelector('#sign-in .ts-signin');`, page);
  check("without a link or sign-in the page asks for sign-in", /invited email/.test(none.text) && none.play && none.create && none.form, none);
  await signIn("ada@example.com", mails);

  const made = await dump("", PRE + `
id('new-name').value='<b>Hollows</b>';document.querySelector('#create button').click();await w(1500);
o.hash=location.hash;o.name=id('name').textContent;o.keep=id('keep').textContent;o.play=!id('play').hidden;`, page);
  check("an invited player can create an adventure, and it opens and is saved", /^#adventure=/.test(made.hash) && made.name === "<b>Hollows</b>" && /is in your campaigns/.test(made.keep) && made.play, made);

  // The start, in an adventure of its own: what is settled before the first scene, and what the empty writing box asks (PROXIE pp.14 to 18, 27).
  const fresh = await dump("", PRE + `
id('new-name').value='Fresh';document.querySelector('#create button').click();await w(1500);
const hint=()=>document.querySelector('.ProseMirror [data-placeholder]')?.dataset.placeholder,line=x=>id('setup-'+x).querySelector('p').textContent,ticks=()=>['crew','job','meters'].filter(x=>id('setup-'+x).classList.contains('done')).join();
o.hash=location.hash;o.hint=hint();o.setup=!id('setup').hidden&&id('steps').hidden;o.ticks=ticks();
const f=document.createElement('iframe');f.style.cssText='position:fixed;top:0;left:0;z-index:99;border:0;width:320px;height:600px';f.src=location.href;document.body.appendChild(f);
const d=()=>f.contentDocument;for(let i=0;i<200&&!d().querySelector('#setup-crew p')?.textContent;i++)await w(50);await w(300);const on=x=>d().getElementById(x).getBoundingClientRect();o.first=on('writer').bottom<300&&on('setup-crew').top<480;o.width=d().documentElement.scrollWidth;f.remove();
await server('POST','/crew',{sheet:{_v:1,name:'<b>Reyes</b>'}});document.dispatchEvent(new Event('visibilitychange'));await w(800);o.crew=line('crew');o.sheet=id('setup-crew').querySelector('a').getAttribute('href');
id('setup-offer').click();await w(50);await settled();o.offerHint=hint();o.offer=line('job');id('choice').querySelector('input').checked=false;id('choice').querySelector('[data-job="take"]').click();await w(50);await settled();id('continue').click();
o.takenHint=hint();o.unset=ticks();id('sector').value='0';document.querySelector('#sector-form button').click();await w(800);o.meters=line('meters');o.set=ticks();
type('Reyes needs rent');await w(1200);await meter('survival',1,1);o.byHand=line('meters');
id('scene-name').value='The unit';document.querySelector('#next button.main').click();await w(800);o.scene=hint();o.gone=id('setup').hidden&&!id('steps').hidden;
id('close-scene').click();o.canEnd=!!id('ended').offsetParent&&!id('ended').checked&&id('ended-line').textContent;id('ended').click();id('next-cancel').click();
id('close-scene').click();o.unticked=!id('ended').checked;id('close-done').click();await w(800);o.closed=hint();o.stillOn=!!id('job').querySelector('[data-job="finish"]');
id('scene-name').value='The street';document.querySelector('#next button.main').click();await w(800);
id('close-scene').click();id('ended').click();id('close-done').click();await w(1600);o.finished=hint();o.story=cards().slice(-2).map(x=>x.textContent).join(' | ');
const after=()=>['rest','debrief','ap','job'].map(k=>id('after-'+k).classList.contains('done')?k:'').filter(Boolean).join();
o.debrief=!!id('job').querySelector('[data-job="debrief"]').offsetParent;o.next=!!id('next').offsetParent;o.list=!!id('after').offsetParent&&!id('job-next').offsetParent;o.todo=after();o.rests=id('after-rest').textContent;id('after-rest-go').click();o.restGo=id('downtime').checked&&document.activeElement===id('scene-name');id('downtime').click();
id('scene-name').value='The bathhouse';id('downtime').click();document.querySelector('#next button.main').click();await w(800);o.restFrame=hint();type('A bathhouse');await w(1200);
id('check').click();await ask(id('question').value,'near-certain',12,9);id('continue').click();o.rest=hint();o.away=!id('after').offsetParent;
id('close-scene').click();id('close-done').click();await w(800);o.rested=after();
id('after-debrief').querySelector('button').click();const form=id('job-body').querySelector('details');form.open=true;form.querySelector('[data-kind="ap"]').click();id('job-body').querySelector('[data-job="debrief"]').click();await w(50);await settled();await w(300);o.debriefed=after();o.ap=id('after-ap').textContent;o.find=id('after-job').textContent;
const leave=t=>{id('stop-open').click();id('stop-line').value=t;document.querySelector('#stop button').click()};leave('At the bathhouse. Next: <b>rent</b>.');await w(800);o.stop=id('stopped').offsetParent&&id('stopped').querySelector('span').textContent;`, page);
  check("the list after a job ticks itself off: rest, debrief, then AP with nothing to spend", fresh.away && fresh.rested === "rest" && fresh.debriefed === "rest,debrief,ap" && /has 1\. 5 AP buys one advance/.test(fresh.ap) && /Find a job/.test(fresh.find), fresh);
  check("a new adventure asks who you are, not what happens next, and shows the setup in place of the scene steps", /^Who are you/.test(fresh.hint) && fresh.setup && fresh.ticks === "", fresh);
  check("on a narrow phone the writing box comes first and the setup starts in the first view", fresh.first && fresh.width <= 320, fresh);
  check("each setup line shows what is settled, and where the meters came from", fresh.crew === "<b>Reyes</b>" && /&character=/.test(fresh.sheet) && /^On offer: /.test(fresh.offer) && fresh.unset === "crew,job" && fresh.set === "crew,job,meters" && /^Surveillance \d, Survival \d, from ./.test(fresh.meters) && /set by hand/.test(fresh.byHand), fresh);
  check("the writing box asks about the job, without the lie", /make of the offer/.test(fresh.offerHint) && /as the client tells it/.test(fresh.takenHint), fresh);
  check("the first scene takes over from the setup and asks for its frame", fresh.gone && /^Where are you, who is present/.test(fresh.scene), fresh);
  check("closing a scene offers Job finished, and only a tick finishes the job", /^Job finished: .+\. Rest and the debrief come next\.$/.test(fresh.canEnd) && fresh.unticked && fresh.stillOn, fresh);
  check("ticked, it closes the scene, finishes the job and lists what comes after", /The scene closes.* \| Job finished: /.test(fresh.story) && fresh.debrief && fresh.next && fresh.list && fresh.todo === "", fresh);
  check("Rest says what skipping costs, and its button sets up a downtime scene", /Skip it and the meters stay as they are/.test(fresh.rests) && fresh.restGo, fresh);
  check("between scenes, after a job and in downtime the box asks what fits", /Where are you now, and what is next/.test(fresh.closed) && /How did the job end/.test(fresh.finished) && /^Where are you, who is present/.test(fresh.restFrame) && /What does the quiet look like/.test(fresh.rest), fresh);
  const order = await dump(fresh.hash, PRE + `
const read=()=>[...document.querySelectorAll('#story .scene.past,#story .scene.wide,#title,#steps,#writer')].filter(x=>x.offsetParent).sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top).map(x=>x.id==='title'?x.textContent:x.id==='steps'||x.id==='writer'?x.id:x.querySelector('span').textContent).join(' | ');
o.shut=read();id('scene-0').parentNode.querySelectorAll('.scene.past')[1].querySelector('button').click();o.open=read();o.read=/The scene closes/.test(id('earlier').textContent);`, page);
  check("earlier scenes come first, in order, then the scene being played, also with an earlier one open", order.shut === "Before the first scene | Scene 1: The unit | Scene 2: The street | Scene 3: The bathhouse // downtime | steps | writer" && order.open === order.shut && order.read, order);
  const later = await dump(fresh.hash, PRE + `
await w(1200);o.top=id('stopped').offsetParent&&id('stopped').querySelector('span').textContent;o.above=id('stopped').getBoundingClientRect().top<id('title').getBoundingClientRect().top;
id('scene-name').value='The market';document.querySelector('#next button.main').click();await w(900);o.passed=id('stopped').hidden;o.gone=id('after').hidden;
id('close-scene').click();id('close-done').click();await w(800);o.still=id('after').hidden&&!!id('job-next').offsetParent;`, page);
  check("a line left when stopping is at the top on return, and goes once the story moves on", fresh.stop === "At the bathhouse. Next: <b>rent</b>." && later.top === fresh.stop && later.above && later.passed, { fresh, later });
  check("the list goes once an ordinary scene starts, and the job button is back", later.gone && later.still, later);

  // The player's own job, from the start of an adventure to its debrief, then one with only its ask and the player's own die.
  const ownJob = await dump("", PRE + `
id('new-name').value='Own job';document.querySelector('#create button').click();await w(1500);const press=x=>id('job').querySelector('[data-job="'+x+'"]').click(),line=()=>id('setup-job').querySelector('p').textContent;
id('setup-own').click();o.open=id('own-job').open;o.noMeters=id('own-meters-line').hidden;id('own-ask').value='Get the <b>chip</b> back';id('own-client').value='Odalys';id('own-sector').value='15';id('own-sector').dispatchEvent(new Event('change'));o.meters=id('own-meters-line').textContent;id('own-payout').value='Debt cleared';
id('own-job').querySelector('.main').click();await w(100);await settled();o.shut=!id('own-job').open;o.said=id('said').textContent;o.lie=/D10 = /.test(id('told').textContent);o.unpaid=/D10 = 4\\D/.test(id('told').textContent);id('continue').click();
o.card=id('log').querySelector('.card').textContent;o.line=line();o.done=id('setup-job').classList.contains('done')&&id('setup-own').hidden;o.levels=id('surveillance').textContent+id('survival').textContent;o.cast=[...id('cast').querySelectorAll('textarea')].some(t=>t.value==='Client: Odalys');o.noTarget=!/Target/.test(id('job-body').textContent);
press('finish');await w(800);o.finished=newest();o.pay=id('job-body').textContent;press('debrief');await w(800);
own(true);press('own');id('own-ask').value='Find my sister';id('own-job').querySelector('.main').click();await w(1000);o.typed=id('job-typed').querySelectorAll('input').length;id('job-typed').querySelector('input').value=5;press('take');await w(50);await settled();o.second=id('told').textContent;id('continue').click();o.key=id('job-key').textContent;own(false);
const f=document.createElement('iframe');f.style.cssText='position:fixed;top:0;left:0;z-index:99;border:0;width:320px;height:600px';f.src=location.href;document.body.appendChild(f);const d=()=>f.contentDocument;for(let i=0;i<200&&!d().querySelector('#setup-crew p')?.textContent;i++)await w(50);await w(300);
d().getElementById('setup-own').click();const box=d().getElementById('own-job').getBoundingClientRect();o.fits=box.left>=0&&box.right<=320&&box.top>=0&&box.bottom<=600&&d().getElementById('own-job').scrollWidth<=box.width;
const g=x=>d().getElementById(x);const long='Get the datachip out of the tenement before the sweep. '+'The building is cleared tomorrow. '.repeat(20);const low=g('own-ask').offsetHeight;g('own-ask').value=long;g('own-client').value='Odalys, a fixer. '.repeat(20);o.grows=g('own-ask').offsetHeight>low*2;
g('own-cancel').click();g('setup-own').click();o.keeps=g('own-ask').value===long;const b2=g('own-job').getBoundingClientRect();o.longFits=b2.top>=0&&b2.bottom<=600&&g('own-job').scrollWidth<=b2.width;
g('own-job').scrollTop=9999;const t=g('own-job').querySelector('.main').getBoundingClientRect();o.reach=t.bottom<=600;`, page);
  check("the player can make up a job where one is rolled, and it gets its lie, meters and client", ownJob.open && ownJob.noMeters && /surveillance 0, survival 2/.test(ownJob.meters) && ownJob.shut && ownJob.said === "The lie" && ownJob.lie && ownJob.levels === "02" && ownJob.cast, ownJob);
  check("it is shown as the player's own, in the player's words", /A job of your own.*Get the <b>chip<\/b> back/.test(ownJob.card) && ownJob.line === "Get the <b>chip</b> back, The Hollows." && ownJob.done && ownJob.noTarget, ownJob);
  // The lie is really rolled here, and on a 4 the payment never existed.
  check("it is finished and debriefed as any job", /Job finished: Get the <b>chip<\/b> back, The Hollows/.test(ownJob.finished) && (ownJob.unpaid ? /payment did not exist/ : /pay you wrote down/).test(ownJob.pay), ownJob);
  check("with their own dice the player types the lie's die, and only the ask is needed", ownJob.typed === 1 && /The job is bait/.test(ownJob.second) && ownJob.key === "Find my sister", ownJob);
  check("the form fits a narrow phone", ownJob.fits, ownJob);
  check("a long job has room, survives closing the form, and the button is still in reach", ownJob.grows && ownJob.keeps && ownJob.longFits && ownJob.reach, ownJob);

  const asked = await dump(made.hash, PRE + `
await meter('surveillance',1,3);o.meters=newest();o.means=id('surveillance-is').textContent;
await ask('Is the line on schedule?','likely',3);
o.open=newest();o.goLocked=id('go').disabled;o.choice=id('choice').textContent;
await act('accept');o.accepted=newest();o.afterAccept=id('choice').hidden;
await ask('is the line on schedule','likely',9);o.repeat=id('again').textContent;
id('changed').click();await w(50);await settled();o.changed=newest();
o.oldAdvice=/Bring this in now/.test(id('log').textContent);o.twistAt=id('twist-at').textContent;await ask('Do the permits hold up?','unlikely',4);await act('push',1);o.pushed=newest();o.level=id('surveillance').textContent;
await ask('Is my ride there?','near-certain',2,9);o.near=newest();o.nearChoice=id('choice').hidden;
await ask('Is there another way out?','very-unlikely',2);o.very=newest();o.veryChoice=id('choice').hidden;
`, page);
  check("several meter clicks are one entry, and level 3 says what it does", /Surveillance 0 to 3/.test(asked.meters) && /TECH and COOL 1 Step down/.test(asked.means), asked);
  check("a NO waits for accept or push, and asking is locked until then", /NO/.test(asked.open) && /Accept this NO/.test(asked.open) && asked.goLocked && /Push with a D10/.test(asked.choice) && !/twist/.test(asked.open), asked);
  check("accepting it checks the twist", /Surveillance twist, D10 = \d+/.test(asked.accepted) && asked.afterAccept, asked);
  check("a twist says when to use it, until the next question is asked", /Bring this in now/.test(asked.accepted) && !asked.oldAdvice && /^Surveillance is 3, so a final roll of 3 or less/.test(asked.twistAt), asked);
  check("the same question is stopped, and can be asked when the situation changed", /already asked/.test(asked.repeat) && /YES/.test(asked.changed), asked);
  check("a pushed 1 is NO, AND and raises the meter", /NO, AND/.test(asked.pushed) && /Surveillance \+1/.test(asked.pushed) && asked.level === "4", asked);
  check("Near Certain reads the higher die", /YES/.test(asked.near) && /D12 = 2, D12 = 9/.test(asked.near) && asked.nearChoice, asked);
  check("a Very Unlikely NO offers no push", /NO/.test(asked.very) && asked.veryChoice, asked);

  const more = await dump(made.hash, PRE + `
o.framing=/YES is good for you/.test(document.querySelector('[for="question"]').textContent);o.kept=cards().length;o.strangerShown=!id('stranger-line').hidden;
own(false);id('question').value='Does the guard let me pass?';pick('even');id('stranger').click();id('go').click();await w(50);await settled();o.stranger=newest();
if(!id('choice').hidden)await act('accept');
id('question').value='What does the fixer want?';id('question').dispatchEvent(new Event('input',{bubbles:true}));o.hint=!id('open-question').hidden&&id('yes-no').hidden&&id('ask-row').hidden;
id('yes-no-after-all').click();o.back=id('open-question').hidden&&!id('yes-no').hidden&&id('question').value==='What does the fixer want?';
id('question').value='';id('question').dispatchEvent(new Event('input',{bubbles:true}));id('question').value='What is it?';id('question').dispatchEvent(new Event('input',{bubbles:true}));
id('search-now').click();await w(50);await settled();o.words=newest();o.formAfter=id('open-question').hidden&&!id('yes-no').hidden&&id('question').value==='';
cards().at(-1).querySelector('button').click();await w(50);await settled();o.second=newest();o.buttons=id('log').querySelectorAll('.card button:not(.tw)').length;
`, page);
  check("the page asks for questions where YES is good for the player", more.framing, more);
  check("the log is still there after coming back", more.kept === 6, more);
  check("at surveillance 4 a stranger question is one die lower", more.strangerShown && /D8 = \d/.test(more.stranger) && /One die lower/.test(more.stranger), more);
  check("an open question turns the form into a keyword search, unless the player says it is yes or no", more.hint && more.back && more.formAfter, more);
  check("a keyword search gives two words, and one more search only", /Keyword search.+ \/ .+\?D66 = .*Take the first meaning/.test(more.words) && /Second and last/.test(more.second) && more.buttons === 0, more);

  // The dice show over the page however far down it is, and the result goes into the story.
  const over = await dump(made.hash, PRE + `
scrollTo(0,document.body.scrollHeight);await ask('Is the door open?','likely',9);
const box=id('roll').getBoundingClientRect();o.open=id('roll').open;o.inView=box.top>=0&&box.bottom<=innerHeight;o.said=id('said').textContent;
id('continue').click();await w(100);o.closed=!id('roll').open;o.focus=document.activeElement.className;o.last=newest();
const at=id('writer').getBoundingClientRect();o.writer=id('writer').previousElementSibling.contains(cards().at(-1))&&at.top>=0&&at.bottom<=innerHeight;`, page);
  check("a roll shows over the page, then leaves you writing under its result", over.open && over.inView && over.said === "YES" && over.closed && /ProseMirror/.test(over.focus) && /Is the door open/.test(over.last) && over.writer, over);

  const wrote = await dump(made.hash, PRE + `
type('Vesper runs now');const b=f=>document.querySelector('[data-format="'+f+'"]');o.unlit=b('bold').getAttribute('aria-pressed');getSelection().selectAllChildren(document.querySelector('.ProseMirror p'));await w(100);b('bold').click();o.lit=b('bold').getAttribute('aria-pressed');
await w(1500);o.saved=id('saved').textContent;const s=await server('GET','');o.note=words(s.notes.at(-1));o.at=s.notes.at(-1).afterSeq===s.seq;`, page);
  check("writing is saved where it was written, and format buttons light up", wrote.lit === "true" && wrote.unlit === "false" && wrote.saved === "Saved" && wrote.at && /"bold".*"Vesper runs now"/.test(wrote.note), wrote);

  const scene = await dump(made.hash, PRE + `
o.back=document.querySelector('.ProseMirror').innerHTML;
const hint=()=>document.querySelector('.ProseMirror [data-placeholder]')?.dataset.placeholder;id('scene-name').value='The dock';document.querySelector('#next button.main').click();await w(800);o.frameHint=hint();
o.title=id('title').textContent;o.step=document.querySelector('[aria-current]').textContent;
document.querySelector('[data-format="numbers"]').click();type('Alarm');await w(1500);
id('check').click();o.checkQuestion=id('question').value;pick('likely');id('go').click();await w(50);await settled();if(!id('choice').hidden)await act('accept');id('roll').close();
o.advice=cards().at(-1).querySelector('.next')?.textContent;o.verdict=cards().at(-1).querySelector('.a').textContent;o.after=document.querySelector('[aria-current]').textContent;o.laterHint=hint();o.log=id('log').textContent;
const holds=()=>id('writer').contains(id('tools'))&&id('writer').contains(document.querySelector('.ProseMirror'));o.bar=holds();o.folded=!/Vesper runs now/.test(id('log').textContent);id('scene-0').querySelector('button').click();document.querySelector('.written .note').click();o.barMoved=holds()&&document.querySelectorAll('#tools').length===1&&id('log').lastElementChild!==id('writer');o.empty=id('question').value==='';
document.querySelector('[data-view="markdown"]').click();await w(800);o.md=id('markdown').textContent;`, page);
  check("the writing is there after coming back", /<strong>Vesper runs now<\/strong>/.test(scene.back), scene);
  check("the formatting bar is in the box being written in, for new and earlier writing", scene.bar && scene.barMoved, scene);
  check("what came before the scene being played is folded away, and opens again", scene.folded && scene.barMoved, scene);
  check("a scene is named, checked and played", scene.title === "Scene 1: The dock" && scene.step === "2 Check" && /start the way I expect/.test(scene.checkQuestion) && scene.after === "4 Play" && scene.empty, scene);
  check("the Check says what to do with its answer", /^YES/.test(scene.verdict) ? /opens as you framed it/.test(scene.advice) : /^Something is different/.test(scene.advice), scene);
  check("a new scene asks for its frame, and after the Check for what happens (PROXIE p.17)", /Where are you, who is present, and what do you want/.test(scene.frameHint) && /what happens next/.test(scene.laterHint), scene);
  check("the story and its Markdown have the scene, the list and the Check", /Alarm/.test(scene.log) && /## Scene 1: The dock\n\n1\. Alarm\n\n> \*\*/.test(scene.md) && /\(Check, Likely/.test(scene.md), scene);

  // Out of the story and back: a roll with the number it moved, then a whole scene.
  const taken = await dump(made.hash, PRE + `
const press=(root,label)=>[...root.querySelectorAll('button')].find(b=>b.textContent===label).click();const told=()=>[...id('removing-says').children].map(l=>l.textContent).join(' ');
await meter('survival',1,2);const had=cards().length,last=cards().at(-1).textContent;o.last=last;
cards().at(-1).parentNode.querySelector('.take-out').click();await w(600);o.open=id('removing').open;o.what=id('removing-what').textContent;o.offer=!id('removing-numbers').hidden&&id('removing-numbers').textContent;o.unticked=!id('removing-back').checked;
id('removing-cancel').click();o.kept=!id('removing').open&&cards().length===had;
cards().at(-1).parentNode.querySelector('.take-out').click();await w(600);id('removing-back').click();id('removing-go').click();await w(1000);
o.gone=cards().length===had-1&&cards().at(-1).textContent!==last;o.level=id('survival').textContent;o.toast=id('gone').textContent;press(id('gone'),'Put back');await w(1000);o.back=cards().at(-1).textContent===last;o.levelBack=id('survival').textContent;
id('remove-scene').click();await w(600);o.scene=id('removing-what').textContent;o.says=told();id('removing-go').click();await w(1000);
o.title=id('title').textContent;o.log=id('log').textContent;o.list=id('removed').textContent;o.md=(await server('GET','/markdown')).markdown;press(id('removed'),'Put back');await w(1000);o.titleBack=id('title').textContent;o.empty=id('removed').hidden;`, page);
  check("an entry asks before it goes, says what it moved, and offers to undo that", taken.open && /Survival 0 to 2/.test(taken.what) && /Survival goes from 2 back to 0/.test(taken.offer) && taken.unticked && taken.kept, taken);
  check("it goes with its number, and comes back with it", taken.gone && taken.level === "0" && /Removed from the story/.test(taken.toast) && taken.back && taken.levelBack === "2", taken);
  check("a whole scene goes from the story and the Markdown, and comes back from the list", taken.scene === "Scene: The dock" && /The whole scene goes, with \d+ entries and 1 piece of writing/.test(taken.says) && taken.title === "<b>Hollows</b>" && !/Alarm/.test(taken.log + taken.md) && /Removed \(1\)Scene: The dock/.test(taken.list) && taken.titleBack === "Scene 1: The dock" && taken.empty, taken);

  const lists = await dump(made.hash, PRE + `
id('sector').value='16';document.querySelector('#sector-form button').click();await w(600);o.levels=id('surveillance').textContent+id('survival').textContent;o.entry=newest();
const f=document.querySelector('[data-list="thread"]');f.querySelector('input').value='Who sent the van?';f.querySelector('button').click();await w(500);
o.open=id('threads-key').textContent;id('thread').querySelector('[type=checkbox]').click();await w(500);o.hidden=id('thread').childElementCount===0&&id('threads-key').textContent;id('finished').click();o.shown=id('thread').childElementCount;o.items=(await server('GET','')).items;
const c=document.querySelector('[data-list="cast"]');['Massoud','Friendly but keeps score','Little Jordania'].forEach((v,i)=>c.querySelectorAll('input')[i].value=v);c.querySelector('button').click();await w(500);
o.castShown=[...id('cast').querySelectorAll('textarea')].map(t=>t.value);const at=id('cast').querySelectorAll('textarea')[1];at.value='Hostile';at.dispatchEvent(new Event('change'));await w(500);
o.cast=(await server('GET','')).items.find(i=>i.list==='cast');`, page);
  check("picking a sector sets both meters and is logged", lists.levels === "23" && /Sector 16, New Dakota/.test(lists.entry), lists);
  check("a thread can be added and ticked off", lists.items?.length === 1 && lists.items[0].done, lists);
  check("a finished thread leaves the list, and can be shown again", lists.open === "1 open" && lists.hidden === "none open" && lists.shown === 1, lists);
  check("a Cast entry takes a name, attitude and location, each can be changed", lists.castShown?.join("|") === "Massoud|Friendly but keeps score|Little Jordania" && lists.cast?.attitude === "Hostile" && lists.cast.location === "Little Jordania", lists);

  const typing = await dump(made.hash, PRE + `
type('Half a ');await meter('survival',-1,1);type('sentence');await w(50);o.text=document.querySelector('.ProseMirror').textContent;o.last=id('log').lastElementChild.textContent;
id('log').lastElementChild.click();type('Next');await w(1500);o.notes=(await server('GET','')).notes.slice(-2).map(words);`, page);
  check("a meter move does not interrupt a sentence, and the story goes on after it", typing.text === "Half a sentence" && typing.last === "Go on writing" && /Half a sentence/.test(typing.notes[0]) && /Next/.test(typing.notes[1]), typing);

  // The narrowest phones: the toolbar and each meter stay on one row, and nothing is wider than the screen.
  const narrow = await dump(made.hash, PRE + `
const f=document.createElement('iframe');f.style.cssText='position:fixed;top:0;left:0;z-index:99;border:0;width:320px;height:600px';f.src=location.href;document.body.appendChild(f);
const d=()=>f.contentDocument;for(let i=0;i<200&&!d().querySelector('#steps li');i++)await w(50);await w(300);
o.story=d().getElementById('story').getBoundingClientRect().top<100;d().getElementById('phone-table').click();o.levels=d().getElementById('phone-levels').textContent;d().querySelector('#pressure .fold-by').click();
const rows=s=>new Set([...d().querySelectorAll(s)].map(b=>Math.round(b.getBoundingClientRect().top))).size;
o.tools=rows('#tools button');o.meter=rows('[data-m=survival]');o.width=d().documentElement.scrollWidth;`, page);
  check("the journal fits a narrow phone, its toolbar and meters on one row each", narrow.tools === 1 && narrow.meter === 1 && narrow.width <= 320, narrow);
  check("on a phone the story comes first, with the levels and the rest one tap away", narrow.story && /^Surveillance \d+, Survival \d+, Edge \d+$/.test(narrow.levels), narrow);

  // Panels fold to their key value, and open when the moment needs them.
  const folds = await dump(made.hash, PRE + `
const out=x=>id(x).classList.contains('out'),seen=x=>!!id(x).offsetParent;o.start=[out('pressure'),out('job'),out('threads'),out('asking')].join();o.level=seen('surveillance')&&!seen('sector');
id('job').querySelector('.fold-by').click();o.job=seen('job-body');id('threads').querySelector('.fold-by').click();o.shut=!seen('thread')&&seen('threads-key');o.kept=localStorage.getItem('ts-solo-open');
id('close-scene').click();o.closing=out('threads')&&!out('asking')&&id('asking-key').textContent;id('next-cancel').click();o.after=[out('threads'),out('asking')].join();`, page);
  check("what is not needed is folded, with its key value in view, and stays as the player left it", folds.start === "false,false,true,true" && folds.level && folds.job && folds.shut && /job/.test(folds.kept) && !/threads/.test(folds.kept), folds);
  check("closing a scene opens the threads and folds the questions, then puts them back", folds.closing === "between scenes" && folds.after === "false,true", folds);

  // The crew: two saved sheets, one opened and rolled from the journal, and an armed system that spends.
  // Chrome's virtual clock does not wait for a file to be read, only for the network, so add() waits on requests.
  const crew = await dump(made.hash, PRE + `
const state=()=>document.querySelectorAll('.member').length;
const add=async(name,style)=>{const d=new DataTransfer();const s={_v:1,name,co:'Ghost',pr:'Courier',hp:'5',hpt0:true,rs:'4',fw:'5',body:'D8',melee:'D8'};for(let i=0;i<10;i++)s['st'+i]=i<style;d.items.add(new File([JSON.stringify(s)],'a.json'));id('crew-pick').files=d.files;const n=state();id('crew-pick').dispatchEvent(new Event('change'));for(let i=0;i<100&&state()===n;i++){await server('GET','');await w(20)}};
o.none=!id('crew-none').hidden;await add('<b>Vesper</b>',2);await add('Okoro',0);
const cardOf=i=>document.querySelectorAll('.member')[i];o.first=cardOf(0).innerText;o.html=cardOf(0).innerHTML;o.links=[...document.querySelectorAll('.member .open')].map(a=>a.getAttribute('href'));
id('by').selectedIndex=1;id('by').dispatchEvent(new Event('change'));o.noStyle=id('styled').disabled;id('by').selectedIndex=0;id('by').dispatchEvent(new Event('change'));
document.querySelector('[data-edge="1"]').click();document.querySelector('[data-edge="1"]').click();await w(1500);o.edgeLog=newest();
id('styled').click();await ask('Is the badge good?','unlikely',9);o.styled=newest();o.edge=id('edge').textContent;o.edgeIs=id('edge-is').textContent;o.toast=id('edge-up').matches(':popover-open')&&id('edge-up').textContent;id('continue').click();
id('scene-name').value='The van';id('close-scene').click();id('close-done').click();await w(800);document.querySelector('#next button.main').click();await w(800);
id('check').click();await ask(id('question').value,'near-certain',12,9);id('continue').click();await w(100);
o.step=document.querySelector('[aria-current]').textContent;o.locked=id('go').disabled&&!id('owed').hidden;o.box=!id('spend-now').hidden;
id('spend-typed').querySelector('input').value=4;id('spend').click();await w(50);await settled();o.spent=newest();o.left=id('edge').textContent;o.after=id('spend-now').hidden&&!id('go').disabled;
document.querySelector('.member .row button').click();await w(600);o.spendOne=newest();o.toastOne=id('edge-up').textContent;for(let i=0;i<4;i++)document.querySelector('[data-edge="1"]').click();o.above=id('edge').textContent+' '+document.querySelectorAll('#edge-bars .on').length;await w(1500);o.style=cardOf(0).querySelector('.stats').innerText;`, page);
  check("saved sheets join the crew, with their names as text", crew.none && crew.links.length === 2 && /<b>Vesper<\/b>/.test(crew.first) && !/<b><b>/.test(crew.html), crew);
  check("a styled question steps up, needs a Style, and arms the system", crew.noStyle && /D10 = 9/.test(crew.styled) && /1 Style spent/.test(crew.styled) && crew.edge === "3" && /Armed/.test(crew.edgeIs) && /System Edge 0 to 2/.test(crew.edgeLog), crew);
  check("the page says when the system gains Edge and when that arms it, and shows more than 3", /\+1, now 3\. The system is armed/.test(crew.toast) && /\+1, now 1\.$/.test(crew.toastOne) && /now 3: armed/.test(crew.styled) && crew.above === "5 5", crew);
  check("after the Check the armed system spends before anything else is asked", crew.step === "3 System spends" && crew.locked && crew.box && /ENVIRONMENTAL HAZARD/.test(crew.spent) && crew.left === "0" && crew.after, crew);
  check("Style spent elsewhere leaves the sheet and becomes Edge", /spends 1 Style. System Edge 1/.test(crew.spendOne), crew);

  const SHEET = "const w=ms=>new Promise(r=>setTimeout(r,ms));const id=x=>document.getElementById(x);";
  const sheet = await dump(crew.links[0].slice(1), SHEET + `
await w(1500);o.name=document.querySelector('[data-k=name]').value;o.title=document.title;o.myLink=!!id('ts-mylink-btn');o.recent=localStorage.getItem('ts-recent');
id('ts-dice-style-up').click();document.querySelector('[data-ts-roll="melee"]').click();await w(4000);o.rolled=id('ts-dice-detail').textContent;o.style=document.querySelector('[data-k=st0]').classList.contains('on');
const box=document.querySelector('[data-k="hpt1"]');box.click();await w(2000);o.saved=id('ts-host-status').textContent;const top=id('ts-to-journal'),r=top.getBoundingClientRect();o.back=top===document.querySelector('.bar').firstElementChild&&r.height>0&&r.top>=0;
scrollTo(0,9999);await w(100);o.stays=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===top;`);
  check("a crew sheet opens from the journal, with no link to keep", sheet.name === "<b>Vesper</b>" && /Hollows/.test(sheet.title) && !sheet.myLink && sheet.back && !/Vesper/.test(sheet.recent ?? ""), sheet);
  check("Style spent on a sheet roll says there what the system gains", /The system gains 1 Edge, now 6: armed/.test(sheet.rolled) && !sheet.style, sheet);
  // The sheet keeps itself: what a roll spends, gains and costs is ticked. Random is fixed in the page's answers, not the Worker.
  const auto = await dump(crew.links[1].slice(1), SHEET + `
await w(1500);const real=window.fetch,on=k=>document.querySelector('[data-k="'+k+'"]').classList.contains('on'),st=()=>[...Array(10).keys()].filter(i=>on('st'+i)).length;
id('ts-dice-style-up').click();o.none=id('ts-dice-style').textContent+id('ts-dice-style-note').textContent;
const die=v=>({size:8,value:v,kind:'base'}),base={id:'x',label:'MELEE',request:{dice:[8,8],modifier:0,attribute:'body',pressure:{meter:'survival',level:4,steps:2}},result:{dice:[die(3),die(2)],successes:0,style:0}};
const push={...base,result:{...base.result,push:{after:[die(2),die(3)],successes:0,success:false,condition:'physical',styleGained:1}}};
window.fetch=(u,x)=>/api\\/rolls/.test(u)?Promise.resolve(new Response(JSON.stringify(/push/.test(u)?push:base))):real(u,x);
document.querySelector('[data-ts-roll="melee"]').click();await w(1500);o.why=id('ts-dice-detail').textContent;const b=id('ts-roll-push-slot').querySelector('button'),r=b.getBoundingClientRect();o.covered=document.elementFromPoint(r.right-3,r.top+3)!==b;
b.click();await w(2500);o.told=id('ts-dice-detail').textContent;o.style=st();o.wounded=on('bodyc');o.canSpend=!id('ts-dice-style-up').disabled;`);
  check("a sheet offers no Style the character does not have", /^0.*no Style to spend/.test(auto.none), auto);
  check("a meter's Steps are said with the roll, and Push is not covered", /Survival 4 takes 2 Steps off/.test(auto.why) && !auto.covered, auto);
  check("a failed push ticks its Condition and its Style on the sheet", /Wounded and 1 Style, now on the sheet/.test(auto.told) && auto.style === 1 && auto.wounded && auto.canSpend, auto);
  const second = await dump(crew.links[1].slice(1), SHEET + "await w(1500);o.name=document.querySelector('[data-k=name]').value;");
  check("so does the second character", second.name === "Okoro", second);
  // The builder is only shown here, not started: starting it would clear the character.
  const way = await dump(crew.links[1].slice(1), SHEET + `
if(location.pathname==='/solo'){o.arrived=true;Object.assign(o,JSON.parse(sessionStorage.getItem('o')))}else{
await w(1000);const f=document.createElement('iframe');f.style.cssText='position:fixed;top:0;left:0;z-index:99;border:0;width:320px;height:600px';f.src='/?phone'+location.hash;document.body.appendChild(f);
const d=()=>f.contentDocument;for(let i=0;i<100&&!(d()&&d().getElementById('ts-to-journal'));i++)await w(50);await w(300);
const seen=x=>{const e=d().getElementById(x),b=e.getBoundingClientRect();return b.width>0&&e.contains(d().elementFromPoint(b.left+b.width/2,b.top+b.height/2))};
f.contentWindow.scrollTo(0,1500);await w(100);o.phone=seen('ts-to-journal')&&!seen('ts-journal-btn');o.width=d().documentElement.scrollWidth;
d().getElementById('bld').classList.add('open');d().body.classList.add('bo');await w(200);o.builder=seen('ts-journal-btn');f.remove();
sessionStorage.setItem('o',JSON.stringify(o));id('ts-to-journal').click();await w(5000)}`, { webgl: true }); // real time: the virtual clock stops at a change of page
  check("the way back to the journal is first on the sheet and stays when it scrolls", sheet.back && sheet.stays, sheet);
  check("on a phone it is there too, with the builder open or not, and it leads to the journal", way.phone && way.builder && way.width <= 320 && way.arrived, way);
  const back = await dump(made.hash, PRE + `o.last=newest();o.first=document.querySelector('.member .stats').innerText.replace(/\\s+/g,' ');`, page);
  check("its roll and its damage are in the journal", /Health ?3|3 Health/.test(back.first) && /MELEE/.test(back.last) && /D8 = \d, D8 = \d/.test(back.last) && /System Edge is now 6: armed/.test(back.last), { back, sheet });
  const gone = await dump(crew.links[0].slice(1).replace(/character=.*/, "character=nobody"), SHEET + "await w(1500);o.text=id('ts-host-dialog').textContent;");
  check("a sheet that is not in the crew points back to the journal", /Back to the journal/.test(gone.text), gone);

  // A job: the offer, one new target, the Lie held until the Check comes back NO, then out, and done.
  const job = await dump(made.hash, PRE + `
const dice=(...v)=>[...id('job-typed').querySelectorAll('input')].forEach((x,i)=>x.value=v[i]);const jobDo=async(where,what)=>{id(where).querySelector('[data-job="'+what+'"]').click();await w(50);await settled()};
own(true);id('job').querySelector('.fold-by').click();o.asks=[...id('job-typed').querySelectorAll('input')].filter(x=>x.offsetParent).length;dice(9,8,4,3,6,3,6);await jobDo('job','offer');o.offer=id('said').textContent;o.told=id('told').innerText;
await jobDo('choice','target');o.once=!id('choice').querySelector('[data-job="target"]');await jobDo('choice','take');id('roll').close();dice(5);await jobDo('job','take');o.lie=id('told').textContent;o.meters=id('surveillance').textContent+id('survival').textContent;o.cast=[...id('cast').querySelectorAll('textarea')].some(t=>/^Client: A movement/.test(t.value));id('continue').click();o.taken=newest();
o.secret=!/bait/.test(id('log').textContent);o.quiet=id('lie-now').hidden;
if(!id('edge-empty').hidden){id('edge-empty').click();await w(800)}
id('scene-name').value='The gate';id('close-scene').click();id('close-done').click();await w(800);document.querySelector('#next button.main').click();await w(800);id('check').click();await ask(id('question').value,'even',4);await act('accept');if(id('roll').open)id('roll').close();
o.strain=!id('lie-now').hidden;id('lie-wait').click();o.waits=id('lie-now').hidden;await jobDo('job','surface');o.out=newest();await jobDo('job','finish');o.done=newest();o.again=!!id('job').querySelector('[data-job="offer"]');o.pay=id('job').textContent;const f=id('job').querySelector('form');f.querySelectorAll('details')[0].querySelectorAll('[data-kind="ap"]').forEach((x,i)=>{if(i<2)x.click()});f.querySelector('[data-kind="rep"][data-row="7"]').click();await jobDo('job','debrief');o.debrief=newest();
const next=id('job').querySelector('.advance');o.next=next.offsetParent&&next.innerText.replace(/\\s+/g,' ');o.focus=id('job').contains(document.activeElement);const to=x=>[...x.querySelectorAll('a')].map(a=>new URL(a.href).hash.split('character=')[1].replace('&advance','')).join();o.sheets=to(next);o.links=to(cards().at(-1));o.crew=(await server('GET','')).crew.map(c=>c.id).join();o.href=new URL(next.querySelector('a').href).hash;`, page);
  const spend = await dump(job.href, SHEET + `await w(1500);const d=id('adv');o.open=d.open;o.held=d.querySelector('.held b').textContent;o.play=document.querySelector('[data-k=ap]').readOnly;o.hash=location.hash;
for(let i=0;i<3;i++)d.querySelector('[data-v=more]').click();const was=document.querySelector('[data-k=fix]').value;d.querySelector('[data-a=buy][data-p=fix]').click();o.said=d.querySelector('.gm').textContent;await w(2500);o.saved=id('ts-host-status').textContent;o.changed=was!==document.querySelector('[data-k=fix]').value;`);
  const spent = await dump(job.href.replace('&advance', ''), SHEET + "await w(1500);o.ap=document.querySelector('[data-k=ap]').value;o.fix=document.querySelector('[data-k=fix]').value;o.shut=!id('adv').open;");
  const marking = await dump(made.hash, PRE + "o.next=!!id('job').querySelector('.advance')?.offsetParent;o.key=id('job-key').textContent;", page);
  check("a job offer is rolled, and its target once more", job.asks === 7 && job.offer === "INFILTRATE / LIABILITY" && /The Hollows/.test(job.told) && job.once, job);
  check("taking the job rolls the lie, sets the meters and notes the client", /The job is bait/.test(job.lie) && job.meters === "02" && /Meters set for The Hollows: Surveillance 0, Survival 2\./.test(job.taken) && job.cast, job);
  check("the lie is held until the job strains, then comes out", job.secret && job.quiet && job.strain && job.waits && /The lie surfaces.*bait/.test(job.out), job);
  check("a finished job makes room for the next", /Job finished: INFILTRATE, The Hollows/.test(job.done) && job.again, job);

  check("the debrief counts each character's yes answers", /It is not Creds, so ask PROXIE/.test(job.pay) && /<b>Vesper<\/b>: AP \+2, Rep -1\. Okoro: AP 0, Rep 0/.test(job.debrief), job);

  check("the debrief leads to every sheet, with what to mark there and what AP buys", /Next: advancement/i.test(job.next) && /<b>Vesper<\/b> AP \+2, Rep -1\. Has 2 AP Spend AP Okoro AP 0, Rep 0\. Has 0 AP Spend AP/i.test(job.next) && /5 AP buys one advance/.test(job.next) && /now on the sheet/.test(job.next) && job.focus && job.crew.includes(",") && job.sheets === job.crew && job.links === job.crew, job);
  check("it is still there on coming back from a sheet", marking.next && marking.key === "AP to spend", marking);
  check("Spend AP opens the sheet at its advances, with the AP there, and nothing to unlock", spend.open && spend.held === "2 AP" && spend.play && !/advance/.test(spend.hash), spend);
  check("an advance bought there is saved", /^FIX is now D\d+, for 5 AP/.test(spend.said) && spend.changed && spent.ap === "0" && spent.shut && spend.said.includes(spent.fix), { spend, spent });

  // Closing: what happened moves the meters. Then a downtime scene brings one down, and empties the Edge.
  const close = await dump(made.hash, PRE + `
id('close-scene').click();o.noJob=id('ended-line').hidden;o.oneDrop=id('closing-triggers').textContent.includes('Laying low')&&!id('closing-triggers').firstChild.open;const box=(m,r)=>id('closing-triggers').querySelector('[data-meter="'+m+'"][data-row="'+r+'"]');box('surveillance',2).click();o.sum=id('closing-sum').textContent;id('close-done').click();await w(800);o.closed=newest();o.step=document.querySelector('[aria-current]').textContent;
document.querySelector('[data-edge="1"]').click();const scenes=async()=>(await server('GET','')).events.filter(e=>e.kind==='scene').length,had=await scenes();
id('scene-name').value='The bathhouse';id('downtime').click();const go=document.querySelector('#next button.main');go.click();go.click();await w(1500);o.started=await scenes()-had;o.title=id('title').textContent;o.marked=!id('job').querySelector('.advance')&&id('job-key').textContent;o.why=id('check-now').textContent;o.early=id('quiet').hidden;
own(true);id('check').click();await ask(id('question').value,'even',9);id('continue').click();await w(100);o.offered=!id('quiet').hidden;
id('quiet-typed').querySelector('input').value=6;id('quiet-go').click();await w(50);await settled();o.quiet=newest();o.once=id('quiet').hidden;if(id('roll').open)id('continue').click();
id('close-scene').click();box('surveillance',22).click();box('survival',18).click();id('close-done').click();await w(800);o.rest=newest();o.edge=id('edge').textContent;`, page);
  check("closing a scene moves the meters by what happened, and offers no Job finished without a job", close.noJob && close.oneDrop && /Surveillance 0 to 2/.test(close.sum) && /Violence with witnesses or cameras \(\+2\)/.test(close.closed) && close.step === "5 Close", close);
  check("a downtime scene takes one recovery and empties the Edge after a job", /: The bathhouse \/\/ downtime$/.test(close.title) && /Survival 2 to 1/.test(close.rest) && !/Surveillance/.test(close.rest) && close.edge === "0", close);

  check("pressing Start twice, with a meter still to save, starts one downtime scene", close.started === 1 && /downtime$/.test(close.title), close);
  check("the next scene puts the advancement step away", close.marked === "none", close);
  check("the Check says why downtime needs it too", /even rest can go sideways/.test(close.why), close);
  check("a downtime scene offers one event roll after its Check, and tells it in the story", close.early && close.offered && /Bathhouse Break/.test(close.quiet) && /Steam and silence/.test(close.quiet) && close.once, close);

  // An Encounter is a real card, from the deck for the place the player picks, and the page remembers the place.
  const met = await dump(made.hash, PRE + `
for(let i=0;i<3;i++)document.querySelector('[data-edge="1"]').click();await w(1500);own(true);
id('scene-name').value='The wastes';document.querySelector('#next button.main').click();await w(800);id('check').click();await ask(id('question').value,'even',9);if(id('roll').open)id('continue').click();await w(100);
o.asks=!id('place-line').hidden;document.querySelector('[name=context][value=system]').click();o.net=id('place-line').hidden;document.querySelector('[name=context][value=sprawl]').click();
id('place').value='zones';id('spend-typed').querySelector('input').value=1;id('spend').click();await w(50);await settled();o.card=newest();id('continue').click();id('edge-empty').click();await w(1000);`, page);
  check("an encounter draws a card from the deck for the place", met.asks && met.net && /Encounter: [A-Z]/i.test(met.card) && /(\d|[JQKA])♥\. Night/.test(met.card) && /Edge 3 to 2/.test(met.card), met);
  const place = await dump(made.hash, PRE + "o.place=id('place').value;", page);
  check("the place stays picked", place.place === "zones", place);

  // How an enemy fights: rolled on a table, then a printed profile. The panel keeps this scene's enemies.
  const foes = await dump(made.hash, PRE + `
own(true);id('foe').value='Two <i>guards</i>';id('doctrine-from').value='street';id('doctrine-from').dispatchEvent(new Event('change'));id('doctrine-typed').querySelector('input').value=1;id('doctrine-go').click();await w(50);await settled();o.told=id('roll').innerText;id('continue').click();
id('doctrine-from').value='corpsec';id('doctrine-from').dispatchEvent(new Event('change'));o.noDie=!id('doctrine-typed').querySelector('input');id('doctrine-go').click();await w(800);o.newest=newest();o.panel=id('foes').innerText;const help=[...id('foes').querySelectorAll('.q-tip')].at(-1),word=cards().at(-1).querySelector('.tw');help.click();word.click();o.help=help.parentNode.querySelector('.tt').textContent;o.word=word.textContent+': '+word.parentNode.querySelector('.tt').textContent;word.click();o.shut=!word.parentNode.querySelector('.tt');
id('scene-name').value='The roof';document.querySelector('#next button.main').click();await w(800);o.next=id('foes').textContent;
const choose=v=>{id('doctrine-from').value=v;id('doctrine-from').dispatchEvent(new Event('change'))};
o.ownHidden=id('own-doctrine').hidden;choose('own');o.ownShown=!id('own-doctrine').hidden&&!id('doctrine-typed').querySelector('input');
id('foe').value='Gate <i>crew</i>';id('own-prefers').value='talking <b>first</b>';id('own-breaks').value='when one is hurt';id('doctrine-go').click();await w(500);o.unfinished=id('foes').textContent;
id('own-never').value='leaves the gate';id('doctrine-go').click();await w(800);o.ownPanel=id('foes').innerText;o.ownCard=newest();o.cleared=!id('own-prefers').value&&!id('own-never').value;
choose('street');o.rollsAgain=id('own-doctrine').hidden&&id('doctrine').checkValidity()===false&&!!id('doctrine-typed').querySelector('input')&&!id('own-doctrine').querySelector(':invalid');choose('own');`, page);
  check("the player can write a doctrine, all three lines, and it joins the panel and the story", foes.ownHidden && foes.ownShown && foes.unfinished === "" && /Gate <i>crew<\/i>[^]*talking <b>first<\/b>[^]*leaves the gate/.test(foes.ownPanel) && /Doctrine \/\/ Your own/.test(foes.ownCard) && /when one is hurt/.test(foes.ownCard) && foes.cleared && foes.rollsAgain, foes);
  check("doctrine terms and setting words explain themselves on a press", /possible way out/.test(foes.help) && /^datalink: The nano-organic/.test(foes.word) && foes.shut, foes);
  check("an enemy gets a doctrine, rolled or ready made, and the panel keeps it for the scene", /Two <i>guards<\/i>/.test(foes.told) && /loud show of force/.test(foes.told) && foes.noDie && /below street level/.test(foes.newest) && /guards[^]*Corpsec patrol/.test(foes.panel) && foes.next === "", foes);

  // A printed scenario: a secret held until it surfaces, a track with the player's own step notes, and a table roll.
  const scenario = await dump(made.hash, PRE + `
id('scenario').querySelector('.fold-by').click();const send=async(f,v)=>{const x=id(f);x.querySelector('input').value=v;x.querySelector('button').click();await w(500)};
await send('add-secret','The <b>cab</b> has a bomb');o.hidden=!id('secrets').querySelector('p').checkVisibility();o.held=id('scenario-key').textContent;
id('add-track').elements.low.value=-3;id('add-track').elements.high.value=3;await send('add-track','Trust');const t=()=>id('tracks').querySelector('.track');
const n=t().querySelectorAll('details input')[1];n.value='It locks the doors';n.dispatchEvent(new Event('change'));await w(500);
for(let i=0;i<2;i++)t().querySelector('button').click();await w(1500);o.track=newest();o.at=t().querySelector('output').textContent;
own(true);id('table-die').value='2d10';id('table-die').dispatchEvent(new Event('change'));[...id('table-typed').querySelectorAll('input')].forEach((x,i)=>x.value=[4,9][i]);await send('table-roll','Scavenger');await settled();o.table=newest();if(id('roll').open)id('continue').click();
id('secrets').querySelector('.row button').click();await w(800);o.out=newest();o.left=id('secrets').childElementCount;own(false);`, page);
  check("a held secret stays closed until it surfaces into the story", scenario.hidden && /1 secret/.test(scenario.held) && /The <b>cab<\/b> has a bomb/.test(scenario.out) && scenario.left === 0, scenario);
  check("quick steps on a track are one entry, with the player's note for the step", /Trust 0 to -2\. It locks the doors/.test(scenario.track) && scenario.at === "-2", scenario);
  check("a scenario's table is rolled into the story", /Scavenger/.test(scenario.table) && /D10 = 4, D10 = 9/.test(scenario.table) && /13/.test(scenario.table), scenario);

  // "I roll my own dice" stays on through a visit to a character sheet, which loads the page afresh.
  const dice = await dump(made.hash, PRE + `const once=!sessionStorage.getItem('back');
if(once){sessionStorage.setItem('back','1');own(true);location.reload();await w(60000)}
o.own=id('own').checked;o.typed=!id('typed').hidden&&id('typed').querySelectorAll('input').length>0;own(false);o.off=localStorage.getItem('ts-solo-own');`, { ...page, webgl: true });
  check("the player's own dice stay on when the page loads again", dice.own && dice.typed && dice.off === "0", dice);

  // Another tab saves the same note first: nothing is overwritten until the player chooses.
  const other = `const n=t=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:t}]}]});const s0=await server('GET','');`;
  const clash = await dump(made.hash, PRE + other + `
await server('PUT','/notes',{afterSeq:s0.seq,content:n('Theirs'),rev:s0.notes.find(x=>x.afterSeq===s0.seq)?.rev??0});type('Mine');await w(1500);
o.box=document.querySelector('.clash').textContent;o.kept=words((await server('GET','')).notes.at(-1));o.saved=id('saved').textContent;
document.querySelector('[data-keep="mine"]').click();await w(800);o.after=words((await server('GET','')).notes.at(-1));o.gone=!document.querySelector('.clash');`, page);
  check("a note changed in another tab is not overwritten", /Theirs/.test(clash.box) && /Theirs/.test(clash.kept) && /another tab/.test(clash.saved), clash);
  check("keeping mine then saves it", /Mine/.test(clash.after) && clash.gone, clash);

  const lost = await dump(made.hash, PRE + `
const real=window.fetch;window.fetch=()=>Promise.reject(new Error('offline'));type(' offline words');await w(1500);
o.saved=id('saved').textContent;const key=Object.keys(localStorage).find(k=>k.startsWith('ts-solo-draft:'));o.key=key;o.draft=localStorage.getItem(key);
window.fetch=real;await w(6000);o.after=id('saved').textContent;o.server=words((await server('GET','')).notes.at(-1));o.left=localStorage.getItem(key);`, page);
  check("without a connection the writing is kept, then saved when it returns", lost.saved === "Not saved yet" && /offline words/.test(lost.draft) && lost.after === "Saved" && /offline words/.test(lost.server) && lost.left === null, lost);
  const draft = JSON.parse(lost.draft);
  const kept = JSON.stringify({ rev: draft.rev + 1, content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "From the closed tab" }] }] } });
  const closed = await dump(made.hash, PRE + `await w(1500);o.shown=document.querySelector('.ProseMirror').textContent;o.server=words((await server('GET','')).notes.at(-1));`, { ...page, head: `localStorage.setItem(${JSON.stringify(lost.key)},${JSON.stringify(kept)})` });
  check("writing left unsaved in a closed tab comes back and is saved", closed.shown === "From the closed tab" && /From the closed tab/.test(closed.server), closed);

  const pasted = await dump(made.hash, PRE + `
const d=new DataTransfer();d.setData('text/html','<p>Safe<img src=x onerror="window.hit=1"><script>window.hit=1<\\/script><a href="javascript:window.hit=1">link</a></p>');
const box=document.querySelector('.ProseMirror');box.focus();box.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));await w(1500);
o.html=box.innerHTML;o.hit=!!window.hit;o.saved=id('saved').textContent;`, page);
  check("pasted web content keeps its words only", /Safelink/.test(pasted.html) && !/<img|<a |<script/.test(pasted.html.replace(/<img class="ProseMirror[^>]*>/g, "")) && !pasted.hit && pasted.saved === "Saved", pasted);

  const shared = await dump(made.hash, PRE + `
o.copy=id('copy').textContent;id('share').click();o.off=id('shared').hidden;id('view-on').click();await w(800);o.link=id('view-link').value;o.on=!id('shared').hidden&&id('view-on').hidden;`, page);
  check("Share makes a view-only link beside the player's own", shared.off && shared.on && /\/solo#view=/.test(shared.link) && shared.copy === "Copy my link", shared);
  const viewed = await dump(new URL(shared.link).hash, PRE + `
o.name=id('view-story').querySelector('h1').textContent;o.cards=id('view-story').querySelectorAll('.card').length;o.note=id('view-story').querySelector('.note').textContent;o.side=id('view-side').textContent;
o.controls=[...document.querySelectorAll('button,input,textarea,select,[contenteditable]')].filter(x=>x.checkVisibility()).length;o.play=id('play').hidden;o.notice=id('notice').textContent;`, page);
  check("the view-only page shows the story and has nothing to press", viewed.name === "<b>Hollows</b>" && viewed.cards > 3 && !!viewed.note && /Pressure.*Threads.*Cast/.test(viewed.side) && viewed.controls === 0 && viewed.play && /View only/.test(viewed.notice), viewed);
  const small = await dump(new URL(shared.link).hash, PRE + `o.fits=document.documentElement.scrollWidth<=innerWidth;`, { ...page, size: "390,844" });
  check("the view-only page fits a phone", small.fits, small);
  const copied = await dump("", PRE + `
const res=await fetch('/api/solo/backup',{headers:{'x-link-token':${JSON.stringify(made.hash.replace("#adventure=", ""))}}});
const d=new DataTransfer();d.items.add(new File([await res.text()],'b.json'));id('restore-pick').files=d.files;id('restore-pick').dispatchEvent(new Event('change'));await w(4000);
o.hash=location.hash;o.cards=cards().length;o.name=id('name').textContent;o.notice=id('notice').textContent;`, { ...page, webgl: true });
  check("a backup file starts a copy of the adventure", /^#adventure=/.test(copied.hash) && copied.hash !== made.hash && copied.cards > 0 && copied.name === "<b>Hollows</b>", copied);

  // Rolling again (ADR 0014), in an adventure of its own.
  const again = await dump("", PRE + `
id('new-name').value='Again';document.querySelector('#create button').click();await w(1500);o.hash=location.hash;
await server('POST','/crew',{sheet:{_v:1,name:'Vesper',st0:true,st1:true,body:'D8',melee:'D8'}});await server('POST','/scenes',{title:'The dock'});`, page);
  const rerolled = await dump(again.hash, PRE + `
const style=()=>document.querySelector('.member .stats').textContent,does=()=>[...document.querySelectorAll('#log [data-do=reroll]')].length;
id('styled').click();await ask('Is it guarded?','even',5);o.spent=style()+id('edge').textContent;id('roll-again').click();
o.warn=id('rerolling').open&&id('rerolling').textContent;o.says=id('reroll-says').textContent;o.focus=document.activeElement.id;
const dice=()=>[...id('reroll-typed').querySelectorAll('input')].map(i=>i.max).join();o.plain=dice();id('reroll-style').click();o.styled=dice();id('reroll-style').click();
id('reroll-cancel').click();o.kept=!id('rerolling').open&&/D12 = 5/.test(newest());id('continue').click();type('Half a word');
document.querySelector('#log [data-do=reroll]').click();id('reroll-typed').querySelector('input').value=8;id('reroll-go').click();await w(600);await settled();
o.said=id('said').textContent;o.back=style()+id('edge').textContent;o.cards=id('log').querySelectorAll('.card').length;o.newest=newest();o.once=does();o.wrote=id('log').textContent.includes('Half a word');id('continue').click();
document.querySelector('[data-m="survival"][data-by="1"]').click();await w(1500);o.after=does();o.link=document.querySelector('.member .open').getAttribute('href');`, page);
  check("a reroll warns first, says what goes back, and can be called off", /usually go with the dice/.test(rerolled.warn) && /Edge goes from 1 back to 0.*Vesper gets back the 1 Style/.test(rerolled.says) && rerolled.focus === "reroll-cancel" && rerolled.plain === "10" && rerolled.styled === "12" && rerolled.kept, rerolled);
  check("a reroll replaces the roll, with the Style back and the writing kept", rerolled.said === "YES" && /D10 = 8/.test(rerolled.newest) && rerolled.cards === 1 && rerolled.spent !== rerolled.back && rerolled.back.endsWith("0") && rerolled.once === 1 && rerolled.wrote, rerolled);
  check("only the newest roll can be rerolled", rerolled.after === 0, rerolled);
  const redone = await dump(rerolled.link.slice(1), SHEET + `
await w(1500);const st=()=>[0,1].map(i=>document.querySelector('[data-k=st'+i+']').classList.contains('on')).join();
id('ts-dice-style-up').click();document.querySelector('[data-ts-roll="melee"]').click();await w(4000);o.spent=st();
id('ts-reroll-ask').click();o.warn=id('ts-reroll').textContent;id('ts-reroll-keep').click();o.kept=!!id('ts-reroll-ask');
id('ts-reroll-ask').click();id('ts-reroll-style').click();id('ts-reroll-go').click();await w(4000);o.styled=st()+id('ts-dice-detail').textContent;
id('ts-reroll-ask').click();id('ts-reroll-go').click();await w(4000);o.back=st();o.told=id('ts-dice-detail').textContent;
const j=await(await fetch('/api/solo',{headers:{'x-link-token':location.hash.replace('#adventure=','').split('&')[0]}})).json();o.edge=j.edge;o.rolls=j.events.filter(e=>e.kind==='roll').length;`);
  check("a sheet roll can be rerolled there, after the same warning", /usually go with the dice.*you get back the 1 Style spent/.test(redone.warn) && redone.kept, redone);
  check("its Style and Edge go back, unless spent again, and the story has one roll", redone.spent === "true,false" && /^true,false.*now 1/.test(redone.styled) && !/from Style/.test(redone.told) && redone.back !== redone.spent && redone.edge === 0 && redone.rolls === 1, redone);

  const phone = await dump(made.hash, PRE + `
o.fits=document.documentElement.scrollWidth<=innerWidth;o.closed=getComputedStyle(id('asking')).display;id('phone-ask').click();
const a=id('asking').getBoundingClientRect();o.sheet=a.top>=0&&a.bottom<=innerHeight+1;
await ask('Is the lift working?','likely',9);const box=id('roll').getBoundingClientRect();o.inView=id('roll').open&&box.top>=0&&box.bottom<=innerHeight;o.shut=!document.body.classList.contains('sheet');`, { ...page, size: "390,844" });
  check("on a phone Ask PROXIE opens over the story, and so does the roll", phone.fits && phone.closed === "none" && phone.sheet && phone.inView && phone.shut, phone);

  const threeD = await dump(made.hash, PRE + `
await ask('Is it dry?','likely',11);await w(200);o.said=id('said').textContent;o.box=!id('box').hidden&&!!id('box').querySelector('canvas');`, { ...page, webgl: true });
  check("with WebGL the dice show in 3D", threeD.said === "YES, AND" && threeD.box, threeD);
} finally {
  stop();
  close();
}
process.exit(finish() ? 0 : 1);

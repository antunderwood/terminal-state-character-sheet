// Condensed view checks: what it shows, its buttons, and that it never changes what is saved.
const q=k=>document.querySelector('[data-k="'+k+'"]'),P=document.getElementById('p0'),H=window.TSSheet;
const view=x=>document.querySelector('[data-view="'+x+'"]').click(),press=b=>P.querySelector('[data-b="'+b+'"]').click();
const shown=()=>[...document.querySelectorAll('.page')].filter(p=>p.offsetHeight).map(p=>p.id).join();
const vit=n=>{const e=[...P.querySelectorAll('.v0')].find(x=>x.textContent.includes(n));return e.querySelector('.die').textContent+' '+e.querySelector('b').textContent};
localStorage.clear();confirm=()=>true;
H.apply({_v:1,name:'Reyes <b>',ht:'Ringer',rc:'Operations',ss:'Punk',co:'Ghost',ab:'Death-Defying Feat',pr:'Courier',ta:'Subterfuge, Manual Control, Made Up',
body:'D8',flex:'D10',flexc:true,stealth:'D10',mv:'D10',hp:'5',rs:'4',fw:'5',arr:'D10',st0:true,
au0:'Hidden Compartments',ae0:'Holds a light weapon',au1:'constructor',rwn:'Sniper Rifle',rwd:'3',rwam:'D8',ar:'Trench Coat',gi0:'All-Nighter Kit',pa0:'CLOAK',pb0:'1',_sketch:'data:image/gif;base64,R0lGODlhAQABAAAAACw='});
const before=JSON.stringify(H.collect());
ok('the full sheet is the default',shown()==='p1,p2'&&H.view==='full',shown());
view('condensed');
ok('Condensed shows one page instead of the full sheet',shown()==='p0',shown());
ok('switching changes no character data',JSON.stringify(H.collect())===before);
ok('there are no fields of its own to save',!P.querySelector('[data-k],input,select'));
const t=P.textContent;
ok('identity, talents, augments and kit are listed',['Reyes <b>','Ringer (Operations)','Courier','Manual Control','Holds a light weapon','Sniper Rifle','Trench Coat','All-Nighter Kit','CLOAK 1'].every(x=>t.includes(x)),t);
ok('talents say what they do (p.67, p.69)',t.includes('automatic critical success (three successes) on a FLEX skill test')&&t.includes('Use FLEX instead of the vehicle’s MANEUVER for DRIVE'),t);
ok('the concept talent heads its ability instead of repeating, an unknown talent shows by name',t.split('Subterfuge').length===2&&t.includes('[Subterfuge]')&&t.includes('Made Up'),t);
ok('a known augment shows its type',t.includes('[CYB]'),t);
ok('the sketch is shown',!!P.querySelector('.bh0 img'));
ok('a Condition steps the attribute die down',P.querySelector('[data-r=flex] .die').textContent==='D8',P.querySelector('[data-r=flex]').textContent);
press('flexc');ok('the Condition button clears it on the full sheet too',!q('flexc').classList.contains('on')&&P.querySelector('[data-r=flex] .die').textContent==='D10');
press('hp-');press('hp-');ok('losing Health ticks the full sheet’s damage boxes',q('hpt0').classList.contains('on')&&q('hpt1').classList.contains('on')&&vit('Health')==='3 Health of 5',vit('Health'));
press('hp+');ok('regaining Health clears one',!q('hpt1').classList.contains('on')&&vit('Health')==='4 Health of 5',vit('Health'));
ok('a change here is saved',JSON.parse(localStorage.getItem('terminal-state-sheet')).hpt0===true);
press('st+');ok('Style counts up',vit('Style')==='2 Style'&&q('st1').classList.contains('on'),vit('Style'));
press('st-');press('st-');ok('Style stops at 0',vit('Style')==='0 Style'&&P.querySelector('[data-b="st-"]').disabled,vit('Style'));
P.querySelector('[data-b="rs-"]').focus();press('rs-');ok('the keyboard stays on the button after a redraw',document.activeElement.dataset.b==='rs-',document.activeElement.outerHTML.slice(0,80));
for(let i=0;i<3;i++)press('rs-');ok('no Resolve left reads as Broken (p.244)',P.querySelector('.now').textContent.includes('BROKEN'));
H.apply({name:'Other'});ok('a newly loaded character replaces the old one',P.querySelector('h1').textContent==='Other'&&!P.textContent.includes('Sniper'));
H.apply({});ok('a blank sheet still draws',P.querySelector('h1').textContent==='Unnamed');
ok('every ability and professional talent has its line',[...Object.values(CONC).flatMap(c=>c.ab),...Object.values(PR).map(p=>p.t)].every(n=>TX[n.toLowerCase().replace(/[^a-z]/g,'')]),[...Object.values(CONC).flatMap(c=>c.ab),...Object.values(PR).map(p=>p.t)].filter(n=>!TX[n.toLowerCase().replace(/[^a-z]/g,'')]));
H.view='full';ok('a host can show the full sheet without changing the player’s choice',shown()==='p1,p2'&&H.chosenView==='condensed'&&localStorage.getItem('terminal-state-view')==='condensed');
H.view='condensed';document.getElementById('bb').click();ok('the builder opens on the full sheet',shown()==='p1,p2');document.getElementById('bld').classList.remove('open');document.body.classList.remove('bo');
view('full');ok('Full sheet is remembered as the choice',localStorage.getItem('terminal-state-view')==='full'&&shown()==='p1,p2');

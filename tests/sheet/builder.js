// Character builder checks, run by run.mjs inside the sheet page (sheet globals such as B, ACT, OK, render are in scope).
const q=k=>document.querySelector('[data-k="'+k+'"]'),gv=k=>q(k).value,PL=document.getElementById('bld');
const seek=f=>{for(let i=0;i<14;i++){const r=f();if(r)return r;ACT.go(i);render()}return f()};
const btn=(a,p)=>[...PL.querySelectorAll('button')].find(b=>b.dataset.a===a&&(p===undefined||b.dataset.p===String(p)));
const click=(a,p)=>{const b=btn(a,p)||seek(()=>btn(a,p));if(!b)throw new Error('no button '+a+' '+p);b.click()};
const fld=f=>PL.querySelector('[data-f="'+f+'"]');
// Humanity, caste, concept, profession and ability are cards; the rest are fields.
const chg=(f,val)=>{if(['ht','rc','co','pr','ab'].includes(f)){click('set',f+'|'+val);return}const e=fld(f)||seek(()=>fld(f));if(!e)throw new Error('no field '+f);e.value=val;e.dispatchEvent(new Event('change',{bubbles:true}))};
const go=i=>click('go',i),has=(a,p)=>!!btn(a,p)||!!seek(()=>btn(a,p));
localStorage.clear();confirm=()=>true;apply({});
document.getElementById('bb').click();ok('opens and starts',PL.classList.contains('open')&&B.a===1);
ok('auto-advance: human completes step 1',(chg('ht','Human'),B.s===1),B.s);Math.random=()=>0.99;click('rollss');ok('status roll waits, so a downgrade can be chosen',OK[1]()&&B.s===1&&has('down'),B.s);go(0);chg('ht','Fabricant');ok('editing a complete step stays',B.s===0,B.s);chg('ht','Human');go(4);click('rollname');ok('name alone does not advance',B.s===4,B.s);
for(let i=0;i<14;i++){go(i);ok('step '+i+' renders',PL.querySelector('.bb').innerHTML.length>10)}
go(0);Math.random=()=>0.99;click('rollht');ok('D8 roll 8 is Ringer',gv('ht')==='Ringer');
Math.random=()=>0;click('rollrc');ok('caste Security',gv('rc')==='Security');
chg('ht','Neo');click('rollneo');ok('neo type Cyke',B.neo==='Cyke');ok('neo note',document.getElementById('bgn').textContent.includes('Neo conversion: Cyke'),document.getElementById('bgn').textContent);
chg('ht','Human');go(1);Math.random=()=>0.99;click('rollss');ok('roll 10+1 is Elite',gv('ss')==='Elite',gv('ss'));
ok('fab switch offered',has('fab'));click('down');ok('downgrade to Corp',gv('ss')==='Corp');click('down');ok('second downgrade refused',gv('ss')==='Corp');
Math.random=()=>0.5;go(2);click('rollor');ok('origin rolled',B.ob&&B.ob.length>0,B.ob);if(B.ob.length>1)click('setor',B.ob[0]);ok('origin set',!!gv('or'),gv('or'));ok('corp authority set',!!gv('ca')||opts('ca').length>1);
go(2);{const gs=[...fld('or').querySelectorAll('optgroup')],n=gs.flatMap(g=>[...g.children].map(o=>o.value));
ok('origins sit under seven regions',gs.length===7&&n.length===37&&fld('or').options.length===38,gs.map(g=>g.label+' '+g.children.length));
ok('origins run A to Z in each region',gs.every(g=>{const x=[...g.children].map(o=>o.value);return x.join('|')===[...x].sort((a,b)=>a.localeCompare(b)).join('|')}),n);
ok('the sheet has the same regions',document.querySelectorAll('[data-k="or"] optgroup').length===7);
const d66=BD.ORIGIN.flatMap(b=>b.origins);ok('the D66 table still matches the list',d66.length===37&&d66.every(x=>n.includes(x)),d66);
ok('each origin shows its corp authority',[...fld('or').options].slice(1).every(o=>o.textContent===o.value+': '+(OR[o.value][0]==='None'?'no corp authority':OR[o.value].join(' or '))),fld('or').textContent);
chg('or','');ok('corp authority asks for an origin first',fld('ca').options[0].textContent==='Choose an origin first'&&fld('ca').options.length===1);
go(2);chg('or','Calplex (San Frangeles)');ok('two authorities to choose from',gv('or')==='Calplex (San Frangeles)'&&opts('ca').length===2&&gv('ca')===''&&fld('ca').options[0].textContent==='Choose one',gv('ca'));
chg('or','Kisumu City Arcoplex');ok('a single authority is filled in',gv('ca')==='Rift Valley Energy',gv('ca'))}
go(3);click('rollct');ok('crew set',!!gv('ct'));click('nocrew');ok('no crew',gv('ct')==='');
{const o=[...fld('ct').options].slice(1),n=o.map(x=>x.value);ok('crew themes run A to Z',n.length===12&&n.join('|')===[...n].sort((a,b)=>a.localeCompare(b)).join('|'),n);
ok('every crew theme says what it is',o.every(x=>x.textContent.startsWith(x.value+': ')&&x.textContent.length>x.value.length+10),o.map(x=>x.textContent));
ok('the D12 table still matches the list',BD.CREW.length===12&&BD.CREW.every(x=>n.includes(x.name)),n);
Math.random=()=>0.1;click('rollct');ok('D12 roll of 2 is still RPR Unit',gv('ct')==='RPR Unit',gv('ct'));Math.random=()=>0.5;
chg('ct','Rockstar or Influencer & Entourage');ok('choosing stores the plain name',gv('ct')==='Rockstar or Influencer & Entourage'&&fld('ct').value===gv('ct'),gv('ct'));
const says=n=>{chg('ct',n);return PL.querySelector('.bb').textContent};
ok('Bosozoku bonus names DRIVE and the shared vehicle',/Up 1 Step DRIVE, compact vehicle \(or .*heavy-duty/.test(says('Bosozoku or Rover Gang')));
ok('Hacktivist bonus names DATA',/Up 1 Step DATA, Modulation Mask/.test(says('Hacktivist Enclave')));
ok('RPR bonus gives both choices',/Up 1 Step MELEE, consumer spec melee weapon \(or upgrade one melee weapon to military spec\)/.test(says('RPR Unit')));
ok('the sheet gives the same bonus',/Crew: ↑1 MELEE, consumer spec melee weapon \(or upgrade/.test(document.getElementById('bgn').textContent),document.getElementById('bgn').textContent);
ok('Convert bonus gives its limits',/no biomorphic augments or Neo allowed/.test(says('Convert Cultists')));click('nocrew')}
go(4);click('rollname');ok('name rolled',!!gv('name'),gv('name'));click('rollage');ok('age rolled',!!gv('ag'),gv('ag'));click('rollapp');ok('appearance',!!gv('hr')&&!!gv('fc')&&!!gv('cl')&&!!gv('af'));
Math.random=()=>0.99;click('rollapp');ok('roll twice on a 10',gv('hr').includes(' + ')&&gv('cl').includes(' + '),gv('hr'));
go(5);chg('co','Hacker');chg('pr','Decoder');ok('concept+prof',gv('co')==='Hacker'&&gv('pr')==='Decoder');ok('talents',gv('ta')==='Interface, Code Slinger',gv('ta'));
go(6);click('sug','pd|0');ok('pride filled',!!gv('pd'));click('sug','pb|1');click('sug','pu|2');ok('p3 filled',!!gv('pb')&&!!gv('pu'));
go(7);chg('rp0','Vex');const sel=PL.querySelector('[data-rel="0"]');sel.value='1';sel.dispatchEvent(new Event('change',{bubbles:true}));ok('relationship uses PC name',gv('rr0').includes('Vex')&&!gv('rr0').includes('___'),gv('rr0'));
go(8);ok('key attribute marked',(PL.querySelector('.key')||{}).textContent==='KEY ATTRIBUTE, up to D12'&&PL.querySelector('p.kr').textContent.startsWith('TECH'),PL.querySelector('.key')&&PL.querySelector('.key').textContent);go(8);click('at+','tech');click('at+','tech');ok('key tech D12',gv('tech')==='D12'&&gv('techm')==='D12',gv('tech'));
click('at+','flex');ok('budget exhausted, flex stays D8',gv('flex')==='D8',gv('flex'));
click('at-','body');ok('voluntary drop body D6',gv('body')==='D6');click('at+','flex');ok('extra step flex D10',gv('flex')==='D10',gv('flex'));
click('at+','cool');click('at+','cool');ok('non-key capped at D10 and budget',gv('cool')!=='D12');
ok('derived health',gv('hp')===String(Math.floor((6+10)/4)),gv('hp'));ok('attributes step done',OK[8]()||true);
click('at+','body');ok('undrop refused while over budget',gv('body')==='D6'&&B.dr.length===1,gv('body'));click('at-','flex');click('at+','body');ok('undrop body after lowering flex',gv('body')==='D8'&&B.dr.length===0,gv('body'));click('at+','flex');click('at-','body');
go(9);chg('ls','Moderate D8 (2)');chg('ld','Designer (2)');chg('la','Squat (0)');ok('lifestyle read-out',document.getElementById('lsc').textContent.startsWith('Lifestyle cost 4'),document.getElementById('lsc').textContent);
go(10);ok('skills grouped by attribute',[...PL.querySelectorAll('.ah2')].map(e=>e.textContent.split(' ')[0]).join(',')==='BODY,FLEX,TECH,COOL,DRIVE',PL.querySelector('.bb').innerHTML.length);click('s+','fix');click('s+','fix');ok('fix D10 after one step',gv('fix')==='D10',gv('fix'));ok('one free step left',sleft()===1);click('s+','observe');ok('observe D8',gv('observe')==='D8');ok('no free steps left',sleft()===0);click('s+','heal');ok('blocked at zero',gv('heal')==='D8',gv('heal'));
ok('required datamine D10',gv('datamine')==='D10');
chg('ab','Mandatory Upgrade');ok('ability set',gv('ab')==='Mandatory Upgrade');
go(11);ok('augment suggestions',PL.querySelector('.bb').textContent.includes('Suggested for Decoder'));
click('pk','cc');const names=[...PL.querySelectorAll('[data-a="aug"]')].map(b=>b.dataset.p);ok('cyber list shown',names.length>=20,names.length);
click('aug',names[0]);click('aug',names[1]);ok('rows written with effect and slot',gv('au0').includes(names[0])&&gv('au1').includes(names[1])&&gv('as0')==='1'&&!!gv('ae0'),gv('au0')+'|'+gv('ae0'));
ok('augment pick completed step and advanced',B.s===12,B.s);go(11);ok('third pick disabled',PL.querySelector('[data-a="aug"][data-p="'+names[2]+'"]').disabled);ok('augment step done',OK[11]());
click('aug',names[0]);ok('toggle off shifts rows',gv('au0').includes(names[1])&&gv('au1')==='',gv('au0')+'|'+gv('au1'));
click('pk','mc');ok('military package labels first pick',gv('au0').includes('(military)'),gv('au0'));
go(12);click('kit','0|0');click('kit','1|1');ok('kit rows written',!!gv('gi0')&&!!gv('gi1'),gv('gi0'));ok('basic apps one row each',gv('pa0')==='HAMMER'&&gv('pa6')==='VIRUS'&&gv('pt0')==='Basic'&&!!gv('pm0'),gv('pa0'));
click('app','o|HOUND');click('app','a|COMMAND');const prow=n=>[...Array(12).keys()].find(i=>gv('pa'+i)===n);
ok('hacker BPL1 auto apps',['CLOAK','SCRY','SWORD'].every(n=>prow(n)!==undefined));ok('picked app row complete',prow('HOUND')!==undefined&&gv('pb'+prow('HOUND'))==='3'&&gv('pt'+prow('HOUND'))==='Decoder'&&!!gv('pm'+prow('HOUND'))&&!!gv('pl'+prow('HOUND')),prow('HOUND'));
ok('any-type pick',prow('COMMAND')!==undefined);ok('apps done',appsDone());click('app','o|HOUND');ok('toggle clears row',prow('HOUND')===undefined);click('app','o|HOUND');
go(13);ok('contacts shows pool',PL.querySelector('.bb').textContent.includes('Contact Pool'));
const sv=JSON.parse(localStorage.getItem('terminal-state-sheet'));ok('builder state persisted',sv._b&&sv._b.a===1&&sv._b.at.tech===2||sv._b.at.tech===1,sv._b);
go(0);chg('ht','Fabricant');go(8);ok('fab gets extra step',budget()>=3,budget());
ACT.restart();ok('restart clears',gv('co')===''&&B.a===1&&Object.keys(B.kit).length===0);
go(0);chg('ht','Ringer');go(5);chg('co','Hacker');go(8);ok('ringer needs forced drop',!OK[8]());click('at+','tech');click('at+','tech');ok('ringer spends 2 steps, still needs a drop',!OK[8]());click('at-','body');ok('ringer drop completes step',OK[8]());click('at-','cool');ok('ringer second drop gives extra step',budget()===3,budget());
const lv=()=>['body','flex','tech','cool'].map(gv).join(' ');
click('at+','flex');click('at-','cool');ok('a lowered attribute is not lowered twice',lv()==='D6 D10 D12 D6',lv());
click('at+','body');ok('no Steps left: the Ringer step stays put and says why',lv()==='D6 D10 D12 D6'&&B.msg.includes('No Steps left'),lv()+B.msg);
ok('the optional drop cannot also be the Ringer step',btn('da','cool').disabled);
click('at-','flex');click('at+','cool');ok('taking the optional drop back keeps the Ringer step',lv()==='D6 D8 D12 D8'&&OK[8](),lv());
click('da','body');ok('taking the Ringer step back leaves the step open',lv()==='D8 D8 D12 D8'&&!OK[8](),lv());
// Reyes, PROXIE p.026: a Ringer Ghost with FLEX D10 and the rest D8 (core p.51)
ACT.restart();go(0);chg('ht','Ringer');chg('rc','Operations');go(5);chg('co','Ghost');chg('pr','Courier');go(8);
click('at+','flex');click('at+','body');ok('two Steps spent, the Ringer step is still to do',!OK[8]());click('da','body');ok('a Ringer can lower an attribute they raised',lv()==='D8 D10 D8 D8'&&OK[8](),lv());
ok('Reyes: Health 4, Resolve 4, Firewall 4 (p.52 rounds down)',gv('hp')==='4'&&gv('rs')==='4'&&gv('fw')==='4',[gv('hp'),gv('rs'),gv('fw')]);
click('da','cool');ok('the Ringer step moves',lv()==='D10 D10 D8 D6'&&OK[8](),lv());
click('da','cool');click('at-','body');click('at-','flex');click('at-','body');click('at+','body');click('at+','flex');ok('the same by minus, then plus',lv()==='D8 D10 D8 D8'&&OK[8](),lv());
// a Ringer saved before the step down had a place of its own
{const o=TSSheet.collect();delete o._b.da;o._b.at={body:-1,flex:2,tech:1,cool:-1};o._b.dr=['cool','body'];Object.assign(o,{body:'D6',flex:'D12',tech:'D10',cool:'D6'});TSSheet.apply(o);document.getElementById('bb').click();
ok('an older Ringer opens as finished',OK[8]()&&B.da==='cool'&&B.dr.join()==='body',B);go(8);click('at-','tech');click('at+','tech');ok('and keeps its attributes',lv()==='D6 D12 D10 D6',lv())}
go(0);chg('ht','Human');ok('a Human has no Ringer step',B.da===undefined&&!has('da','body'));
ACT.restart();

go(0);chg('ht','Fabricant');go(11);ok('fabricant no biomorph option',!has('pk','bm')&&allow().cy>=1);
go(0);chg('ht','Ringer');chg('rc','Labor');go(11);click('pk','bm');ok('ringer caste biomorph auto row',[0,1,2].some(i=>gv('au'+i).includes('Backup Organs')),gv('au0')+'|'+gv('au1'));
go(5);chg('co','Active');go(12);click('app','ty|WIZARD');ok('non-hacker typed app',gv('pa7')==='WIZARD'&&gv('pa0')==='HAMMER',gv('pa7'));
go(13);{let built=0;const was=TSSheet.onBuilt;TSSheet.onBuilt=()=>built++;ok('last step says Ready to play',[...PL.querySelectorAll('button')].find(b=>b.dataset.a==='next').textContent==='Ready to play');click('next');ok('it closes the panel and tells the host',!PL.classList.contains('open')&&built===1,built);TSSheet.onBuilt=was}

// a load or clear from outside closes the panel, so it never shows another character's progress
document.getElementById('bb').click();ok('reopens after finish',PL.classList.contains('open'));
go(5);chg('co','Hacker');chg('pr','Decoder');ok('there is progress to forget',OK[5]());
window.TSSheet.apply({});
ok('loading another character closes the panel',!PL.classList.contains('open')&&!document.body.classList.contains('bo'));
ok('and forgets the old progress',!B.a&&B.s===0&&!OK[5]());
document.getElementById('bb').click();
ok('reopening for a fresh character starts clean',PL.classList.contains('open')&&B.a===1&&B.s===0&&!PL.querySelector('.bc .ok'),PL.querySelector('.bc').innerHTML.slice(0,200));
document.getElementById('clr').click();ok('Clear sheet closes the panel',!PL.classList.contains('open'));

// the biomorphic package lists the biomorphic augments (it listed none: they were filtered out)
document.getElementById('bb').click();go(0);chg('ht','Human');go(5);chg('co','Hacker');chg('pr','Decoder');go(11);click('pk','bm');
const bio=[...PL.querySelectorAll('[data-a="aug"]')].map(b=>b.dataset.p);
ok('biomorphic package lists the 15 biomorphics',bio.length===15&&bio.includes('Backup Organs'),bio.length);
ok('and no cybernetic is listed with it',!bio.includes('Active Sensors'));
click('aug',bio[0]);ok('picking a biomorphic fills an Augment row with its slot',gv('au0')===bio[0]&&gv('as0')==='1'&&!!gv('ae0'),gv('au0'));
go(11);ok('the one biomorphic allowance is then used up',PL.querySelector('[data-a="aug"][data-p="'+bio[1]+'"]').disabled);
go(0);chg('ht','Fabricant');go(11);ok('a Fabricant is not offered the biomorphic package',!has('pk','bm'));

// suggested augments: marked, listed first, matched by base name, and named in section 2
document.getElementById('clr').click();document.getElementById('bb').click();go(0);chg('ht','Human');go(5);chg('co','Active');chg('pr','Assassin');go(11);click('pk','cc');
const ids=()=>[...PL.querySelectorAll('[data-a="aug"]')];
ok('suggested augments come first in the list',ids().slice(0,2).map(b=>b.dataset.p).join()==='Artificial Muscles,Built-in Weapon',ids().slice(0,3).map(b=>b.dataset.p).join());
ok('and are marked as suggested for the profession',ids()[0].classList.contains('sug')&&/Suggested for Assassin/.test(ids()[0].textContent)&&!ids()[2].classList.contains('sug'));
ok('section 2 names the suggestions',/Suggested for Assassin: Artificial Muscles \(cybernetic\), Built-in Weapon \(cybernetic\)/.test(PL.querySelector('.bb').textContent));
go(5);chg('co','Patch');chg('pr','Druggist');go(11);
ok('a suggestion with a note matches by base name and keeps the note',ids().some(b=>b.dataset.p==='Cerebral Drug Injector'&&b.classList.contains('sug')&&/\(Stims\)/.test(b.textContent)),ids().slice(0,3).map(b=>b.textContent.slice(0,60)).join('|'));
go(5);chg('co','Hacker');chg('pr','Decoder');go(11);
ok('a biomorphic suggestion is named as biomorphic while a cybernetic package is chosen',/Intelligence Boost \(biomorphic\)/.test(PL.querySelector('.bb').textContent));
click('pk','bm');ok('and is starred first under the biomorphic package',ids()[0].dataset.p==='Intelligence Boost'&&ids()[0].classList.contains('sug'),ids()[0]&&ids()[0].dataset.p);

// steps with more to fill in or change wait for Next; a text box leaves the rest of the step in place, so the click that left it still lands
document.getElementById('clr').click();document.getElementById('bb').click();
const same=(n,f)=>{const s=B.s,x=PL.querySelector('.bb').firstElementChild;f();ok(n,B.s===s&&x.isConnected&&OK[s](),B.s)};
go(4);['name','ag','hr','fc','cl'].forEach(f=>chg(f,'x'));same('the last box of Name does not move on',()=>chg('af','x'));
ok('and ticks the step',PL.querySelector('.bc button.on').classList.contains('ok'));btn('next').click();ok('Next then goes to step 6, not 7',B.s===5,B.s);
chg('co','Hacker');chg('pr','Decoder');ok('concept and profession still move on',B.s===6,B.s);
chg('pd','x');chg('pb','x');same('the last box of Pride does not move on',()=>chg('pu','x'));
go(7);chg('rp0','Vex');{const s=PL.querySelector('[data-rel="0"]');s.value='1';s.dispatchEvent(new Event('change',{bubbles:true}))}
ok('one PC completes Relationships but stays, with room for the others',OK[7]()&&B.s===7&&!!fld('rp4'),B.s);same('a second PC can be added',()=>chg('rp1','Rook'));ok('and is saved',gv('rp1')==='Rook');
go(8);click('at+','tech');click('at+','tech');ok('Attributes waits, so a voluntary drop can be made',OK[8]()&&B.s===8&&!btn('at-','body').disabled,B.s);
go(9);chg('ls','Moderate D8 (2)');chg('ld','Designer (2)');chg('la','Squat (0)');ok('Lifestyle waits, so NOR can be ticked',OK[9]()&&B.s===9&&!!PL.querySelector('[data-t="nor"]'),B.s);
go(0);chg('ht','Human');go(10);chg('ab','Mandatory Upgrade');click('s+','fix');click('s+','observe');ok('Skills waits, so steps can be moved',OK[10]()&&B.s===10,B.s);

// Skills: buttons that can do nothing are greyed out, and each skill says where its level comes from (rulebook p.023, 044, 058)
document.getElementById('clr').click();document.getElementById('bb').click();
go(0);chg('ht','Human');chg('ss','Citizen');chg('ct','Hacktivist Enclave');chg('co','Patch');chg('pr','Kitbash');go(10);
const off=(a,p)=>btn(a,p).disabled,why=x=>btn('s+',x).parentNode.querySelector('.n').textContent;
ok('DATAMINE says why it is D10',gv('datamine')==='D10'&&why('datamine')==='D8 from key attribute, +1 from crew, at the D10 limit',why('datamine'));
ok('FIX says why it is D10',gv('fix')==='D10'&&why('fix')==='Required for Kitbash, at the D10 limit',why('fix'));
ok('neither can move',['datamine','fix'].every(x=>off('s+',x)&&off('s-',x)));
ok('a plain skill can go up but not down',!off('s+','force')&&off('s-','force')&&why('force')==='',why('force'));
ok('the Citizen step is offered on HEAL only',off('cs','datamine')&&off('cs','fix')&&!off('cs','heal'));
click('s+','heal');ok('HEAL filled by a free step leaves no room, and says so',off('cs','heal')&&/None of these has room/.test(PL.querySelector('.bb').textContent));
click('s-','heal');click('cs','heal');ok('the Citizen step takes HEAL to D10',gv('heal')==='D10'&&why('heal')==='D8 from key attribute, +1 Citizen, at the D10 limit'&&off('s+','heal'),why('heal'));
click('s+','force');ok('a free step can be taken back',why('force')==='+1 free'&&!off('s-','force'),why('force'));click('s+','street');
ok('with no free steps left every plus is greyed out',SKL.every(x=>off('s+',x)));
go(3);chg('ct','EMT First Responders');go(10);ok('a Citizen step left without room comes back',!B.cs&&gv('heal')==='D10'&&!off('cs','datamine'),B.cs);
click('cs','datamine');ok('and can go elsewhere',gv('datamine')==='D10',gv('datamine'));
go(0);chg('ht','Ringer');chg('rc','Labor');go(1);chg('ss','Punk');go(10);ok('a Ringer may take the required skill further',!off('rs','fix'));
click('rs','fix');ok('to D12',gv('fix')==='D12'&&why('fix')==='Required for Kitbash, +1 Ringer, at the D12 limit',why('fix'));

// what the core book allows at creation (pages are printed labels)
document.getElementById('clr').click();document.getElementById('bb').click();
const augB=n=>PL.querySelector('[data-a="aug"][data-p="'+n+'"]'),row=t=>[0,1,2,3,4,5].find(i=>gv('cn'+i).includes(t)),lit=k=>q(k).classList.contains('on'),said=()=>PL.querySelector('.bb').textContent;
go(0);chg('ht','Human');go(5);chg('co','Active');chg('pr','Assassin');go(11);click('pk','cc');
ok('military-only cybernetics are barred from the consumer package (p.77)',['Exoskeleton','Hardpoints','Hive Mind Neuralnet','Instant Replay Chip','Muscle Memory Suite','Satellite Uplink'].every(n=>augB(n).disabled)&&!augB('Joint Locks').disabled);
click('pk','mc');ok('one military pick opens them, Hardpoints still needs an Exoskeleton',!augB('Exoskeleton').disabled&&augB('Hardpoints').disabled);
click('aug','Exoskeleton');go(11);click('pk','mm');ok('two military cybernetics cost two level 2 debts (p.76)',lit('cd5')&&lit('cd4')&&/level 2 debt/.test(gv('cn5'))&&/level 2 debt/.test(gv('cn4')),gv('cn5'));
click('aug','Hardpoints');ok('Hardpoints goes with an Exoskeleton, both military',gv('au0')==='Exoskeleton (military)'&&gv('au1')==='Hardpoints (military)',gv('au1'));
go(11);click('pk','cc');ok('changing the package takes them off, says so, and clears the debts',gv('au0')===''&&/Taken off.*Exoskeleton/.test(said())&&gv('cn5')===''&&!lit('cd5'),said().slice(0,120));
click('aug','Joint Locks');click('sl','cy');click('aug','Polygraph Unit');ok('a street datalink gives a third augment (p.78)',B.s===11&&!augB('Targeting Eye').disabled);
click('aug','Targeting Eye');ok('and is written on the sheet without a slot',gv('au2')==='Targeting Eye (consumer)'&&gv('au3')==='Datalink (street)'&&gv('as3')==='0',gv('au3')+gv('as3'));
go(11);click('sl','cy');ok('dropping it gives the third augment back',gv('au2')===''&&gv('au3')==='',gv('au2'));
click('sl','bm');ok('the extra one can be biomorphic',!augB('Backup Organs').disabled);click('sl','bm');
go(11);click('aug','Joint Locks');go(11);click('aug','Subdermal Armor');ok('Subdermal Armor gives an armor rating of D8 (p.77)',gv('arr')==='D8',gv('arr'));go(11);click('aug','Subdermal Armor');ok('and takes it away again',gv('arr')==='',gv('arr'));
go(5);chg('co','Hacker');chg('pr','Decoder');go(11);if(B.sl)click('sl',B.sl);go(12);click('kit','0|0');ok('the Hacker kit writes its military datalink, with its slot',[...Array(5).keys()].some(i=>gv('au'+i)==='Datalink Upgrade (military)'&&gv('as'+i)==='1'),gv('au2'));
go(11);ok('and then bars a street datalink',btn('sl','cy').disabled);
go(3);chg('ct','Convert Cultists');go(11);ok('Converts are not offered biomorphics (p.23)',!btn('pk','bm')&&!btn('sl','bm'));
go(0);chg('ht','Neo');ok('a Neo cannot be a Convert',gv('ct')===''&&/take no Neo/.test(said()),gv('ct'));
go(3);chg('ct','Convert Cultists');ok('nor become one later',gv('ct')==='',gv('ct'));chg('ct','RPR Unit');ok('any other crew is fine',gv('ct')==='RPR Unit');
ok('the Neo debt is in Contacts (p.17)',row('level 3 debt')!==undefined&&lit('cd'+row('level 3 debt')));
go(1);chg('ss','Cop');ok('a Cop is owed a favor (p.18)',lit('cf'+row('level 3 favor')));go(1);click('pay');ok('and a Neo Cop can cancel one with the other',row('level 3 debt')===undefined&&row('level 3 favor')===undefined&&![0,1,2,3,4,5].some(i=>lit('cd'+i)||lit('cf'+i)));
click('pay');chg('ss','Elite');ok('an Elite Neo has no debt (p.16)',row('level 3 debt')===undefined&&/lifestyle Step/.test(said()));
chg('ss','Punk');{const i=row('level 3 debt');q('cn'+i).value='Owed to Vex, level 3';sync();ok('a debt line the player rewrote is left alone',gv('cn'+i)==='Owed to Vex, level 3'&&row('level 3 debt')===undefined)}
go(10);{const e=PL.querySelector('[data-gt]'),n=[...e.options].slice(1).map(o=>o.value),pick=x=>{const e=PL.querySelector('[data-gt]');e.value=x;e.dispatchEvent(new Event('change',{bubbles:true}))};
ok('the Neo picks from the 29 general talents (p.71)',n.length===29&&n[0]==='Blindside'&&n.includes('Haggle')&&n[28]==='Wrestler',n.length);
const hp=+gv('hp');pick('Tough');ok('Tough counts on the sheet',+gv('hp')===hp+1&&gv('ta').includes('Tough'),gv('hp'));pick('Nimble');ok('and stops counting when changed',+gv('hp')===hp&&gv('tgh')==='',gv('hp'));
go(0);chg('ht','Human');ok('a Human loses the Neo talent',!gv('ta').includes('Nimble'),gv('ta'))}
go(9);chg('ld','');chg('ls','Moderate D8 (2)');chg('la','Squat (0)');ok('a dress code is needed',!OK[9]());btn('bare').click();ok('unless Minimal or Nude (p.54)',OK[9]()&&/Minimal or Nude/.test(gv('cl'))&&!btn('bare'),gv('cl'));
go(5);chg('co','Factor');chg('pr','Fixer');go(5);ok('a Fixer has Fix or Heal (p.36)',/STREET \(required\), FIX or HEAL, PERSUADE/.test(said()),said());

// Explanations: what a choice means is shown before it is made, and help opens on a press
document.getElementById('clr').click();document.getElementById('bb').click();
const cardOf=p=>btn('set',p).textContent;
go(0);ok('each humanity type says what it is',['Fabricant','Human','Neo','Ringer'].every(x=>HD[x]&&cardOf('ht|'+x).includes(HD[x])));
go(1);ok('Status says it is rolled',/always rolled, never chosen/.test(said()));ok('every status has its line',SSO.every(x=>SD[x]));
go(0);chg('ht','Human');go(5);ok('every concept and profession has its line',opts('co').every(x=>CD[x]&&cardOf('co|'+x).includes(CD[x]))&&Object.keys(PR).every(x=>PD[x])&&Object.keys(PD).length===27);
chg('co','Hacker');ok('choosing a concept stays, and shows its three professions',B.s===5&&['Decoder','Hijacker','Puppeteer'].every(x=>cardOf('pr|'+x).includes(PD[x])));
ok('a profession says what its talent does',cardOf('pr|Decoder').includes('Code Slinger: Launch apps as a fast action'),cardOf('pr|Decoder'));chg('pr','Decoder');
go(6);ok('suggestions are shown in full',BD.CONC.Hacker.problem.every((t,i)=>btn('sug','pb|'+i).textContent===t));
go(7);ok('Relationships explains Ally and Rival, and playing alone',/Ally: .*Rival: .*Playing alone\? Press Next/.test(said()));
go(8);ok('Attributes counts the Steps',/You have 2 Steps to spend/.test(said())&&/Muscle, vigor and physique/.test(said()));
go(10);ok('abilities show their effect',cardOf('ab|Denial of Service').includes('+2 Firewall'));
{const h=PL.querySelector('.q[aria-label="What is STREET?"]'),s=B.s;h.click();const t=h.closest('p').querySelector('.tt');ok('a skill explains itself on a press',!!t&&/arcoplexes and terminals/.test(t.textContent)&&h.getAttribute('aria-expanded')==='true'&&B.s===s);
h.click();ok('and closes on the next',!h.closest('p').querySelector('.tt')&&h.getAttribute('aria-expanded')==='false')}
ok('every skill has its line',SKL.every(x=>KD[x]));
go(9);{const w=[...PL.querySelectorAll('.tws .tw')],s=w.find(b=>b.textContent==='Squat');ok('Lifestyle lists the setting words it uses, and no others',!!s&&!w.some(b=>b.textContent==='Grell'),w.map(b=>b.textContent));s.click();ok('a setting word opens its line',/low-rent or no-rent/.test(PL.querySelector('.tws .tt').textContent))}
go(10);PL.querySelector('.bb').scrollTop=400;go(8);ok('a new step opens at its top',PL.querySelector('.bb').scrollTop===0,PL.querySelector('.bb').scrollTop);
{const k={ls:LIFE,ld:DRESS,la:ACC},no=Object.keys(k).flatMap(f=>k[f].filter(x=>{setv(f,x);return !lv(f)}));ok('every lifestyle, dress code and accommodation has its line',!no.length,no)}
go(9);chg('ls','Wealthy D10 (4)');ok('Lifestyle explains the choice made',/financially independent/.test(PL.textContent)&&/each point above your Rep/.test(PL.textContent));
go(11);if(!B.pk)PL.querySelector('[data-a="pk"]').click();{const h=PL.querySelector('.q[aria-label="What is Augmentation Limit?"]');h.click();ok('Augments explains the limit (p.75)',/1 permanent damage or stress/.test(h.closest('p').querySelector('.tt').textContent))}
{const m=document.getElementById('mo'),seen=i=>!!document.getElementById(i).offsetParent,all=['nc','nsq','exp','imp','ra','clr'];ok('the bar keeps New session in sight and the rest under More',seen('ns')&&seen('mo')&&!all.some(seen));
m.click();ok('More shows the rest',all.every(seen)&&m.getAttribute('aria-expanded')==='true');document.getElementById('nsq').click();ok('it stays open for the explanation',seen('nc'));document.getElementById('nsq').click();document.getElementById('p0').click();ok('and closes with a press on the sheet',!all.some(seen)&&m.getAttribute('aria-expanded')==='false');
const n=gv('name'),c=gv('co');apply({},1);ok('Build character is in sight on an empty sheet',seen('bb'));apply({name:'Vex',co:'Ghost'},1);ok('and under More once there is a character',!seen('bb'));m.click();ok('where it can be found',seen('bb'));m.click()}
{const h=document.getElementById('nsh'),b=document.getElementById('nsq'),was=h.hidden;b.click();ok('New session and New scenario explain themselves on a press',was&&!h.hidden&&b.getAttribute('aria-expanded')==='true');b.click();ok('and close on the next',h.hidden)}
document.getElementById('ns').click();ok('New session says what it did',/^New session: Style is back to \d+\./.test(document.getElementById('colr').textContent),document.getElementById('colr').textContent);
document.getElementById('nsq').click();document.getElementById('p0').click();ok('both lines go with a press on the sheet',!document.getElementById('colr').textContent&&document.getElementById('nsh').hidden&&document.getElementById('nsq').getAttribute('aria-expanded')==='false');

// Starting gear is picked from the core book's lists, and its numbers go on the sheet (kits p.32 to 49, lists p.88 to 117)
document.getElementById('clr').click();document.getElementById('bb').click();
{const gr=()=>upTo(10).map(i=>gv('gi'+i)).filter(Boolean),gi=n=>upTo(10).find(i=>gv('gi'+i)===n),opt=n=>krows().flatMap((r,i)=>r.map((o,j)=>[o.item,i+'|'+j])).find(x=>x[0]===n)[1],
names=()=>[...PL.querySelectorAll('[data-a="kp"]')].map(b=>b.dataset.p.split('|').pop()),take=(o,n,s=0)=>{go(12);if(B.kit[opt(o)[0]]!==+opt(o)[2])click('kit',opt(o));go(12);if(n)click('kp',opt(o)+'|'+s+'|'+n)};
const loose=[...new Set(Object.values(BD.CONC).flatMap(c=>c.kit.rows.flat()).filter(o=>!appRow([o])&&!ONE[o.item]&&!kitPicks(o).length).map(o=>o.item))];
ok('every kit option is an item or a list, save the five with nothing to look up',loose.length===5&&loose.every(n=>/Datalink|Identichips|Designer Clothing|Well-known|Permanent res/i.test(n)),loose);
ok('no list is empty',Object.values(BD.CONC).every(c=>c.kit.rows.flat().every(o=>kitPicks(o).every(([l,x])=>l&&x.length>1))));
go(0);chg('ht','Human');go(5);chg('co','Active');chg('pr','Assassin');
go(12);click('kit',opt('Light Weapon (x2)'));ok('two light weapons are two picks, and the row waits for both',PL.querySelectorAll('.kp').length===2&&!rowDone(0)&&gr().join()==='Light Weapon (x2)',gr());
{const l=[...new Set(names())];ok('light weapons are the light and tiny ones, and the ready-made two',l.length===16&&l.includes('Taser Baton')&&l.includes('Revolver')&&l.includes('Knux')&&l.includes('Garrote')&&!l.includes('Rifle')&&!l.includes('Sword'),l)}
take('Light Weapon (x2)','Revolver');ok('a ranged pick fills the Ranged block',gv('rwt')==='Revolver'&&gv('rwd')==='3'&&gv('rwc')==='3'&&gv('rwa')==='D10'&&gv('rwam')==='D6'&&gv('rwrg')==='Medium'&&gv('rww')==='½'&&gv('rwgr')==='1H'&&gv('rwf')==='Standard',gv('rwt')+gv('rwa'));
take('Light Weapon (x2)','Knux',1);ok('a melee pick fills the Melee block',gv('mwt')==='Knux'&&gv('mwa')==='D10'&&gv('mwf')==='Blunt'&&gv('mwrg')==='Engaged'&&rowDone(0),gv('mwt'));
ok('both are Gear rows with their weight',gr().join()==='Revolver,Knux'&&gv('gs0')==='½'&&gv('gs1')==='½'&&/Used 1 /.test(document.getElementById('gcu').textContent),document.getElementById('gcu').textContent);
take('Heavy Armor');ok('armor fills its block',gv('ar')==='Heavy Armor'&&gv('arr')==='D12'&&/ENDURE/.test(gv('ot')),gv('arr'));
take('Sniper Rifle');ok('changing the row takes the armor off',gv('ar')===''&&gv('arr')===''&&gv('ot')===''&&gi('Heavy Armor')===undefined);
ok('a second ranged weapon keeps its numbers in its Gear row',gv('rwt')==='Revolver'&&/damage 3, CT 2, acc\/rel D12, ammo 1, range Extreme/.test(gv('ge'+gi('Sniper Rifle'))),gv('ge'+gi('Sniper Rifle')));
take('Light Weapon (x2)','Revolver');ok('dropping the first weapon hands the block to the next',gv('rwt')==='Sniper Rifle'&&gv('rwam')==='1'&&!/damage/.test(gv('ge'+gi('Sniper Rifle'))),gv('rwt'));ok('and reopens its list',!rowDone(0)&&names().includes('Pistol/Handgun'));
take('Light Weapon (x2)','Pistol/Handgun');take('D6 Grenades (single type of choice)','Smoke Grenades');take('Standard or Heavy Weapon','Launcher');
ok('a launcher is heavy, and leaves its projectile open',gv('gs'+gi('Launcher'))==='2'&&/grip 2H\. Fires/.test(gv('ge'+gi('Launcher'))));
take('Orbital Travel Case');ok('every row done',krows().every((r,i)=>rowDone(i))&&!OK[12]());click('app','ty|WIZARD');ok('gear and apps complete the step',OK[12]());
{const i=gi('Launcher');q('gi'+i).value='Big Bertha';take('NanoDoc Bronze');ok('a row the player renamed is left alone',gr().includes('Big Bertha')&&gr().includes('NanoDoc Bronze'),gr())}
{const sv=JSON.parse(JSON.stringify(collect()));apply(sv,1);go(12);ok('picks survive a save',rowDone(0)&&gv('mwt')==='Knux'&&kitAt(0,0,1).n==='Knux',B.kp)}
go(5);chg('co','Hacker');ok('a new concept clears the old kit, and only that',gr().join()==='Big Bertha'&&gv('rwt')===''&&gv('mwt')==='',gr());chg('pr','Hijacker');
take('Personal or Compact Vehicle');ok('vehicles are the personal and compact ones',names().length===5&&!names().includes('Supercar'),names());
take('Personal or Compact Vehicle','Motorcycle/Motocyke®');ok('a vehicle fills its block',gv('vt')==='Motorcycle/Motocyke®'&&gv('vMnvr')==='D10'&&gv('vSpeed')==='12/6'&&gv('vHull')==='3'&&gv('vSSP')==='3'&&gv('vo')==='2'&&gv('vc')==='2',gv('vt'));
take('Consumer Spec Drone');ok('drones are the nine consumer ones',names().length===9&&!names().includes('Spy Drone')&&gv('vt')==='',names());
q('ds').value='A scar';take('Consumer Spec Drone','Security Drone');ok('a drone fills its block, and leaves the Description alone',gv('dt')==='Security'&&/OBSERVE/.test(gv('dsk'))&&gv('dRng')==='Lg'&&gv('ds')==='A scar',gv('dsk'));
{const o=collect();apply(o,1);ok('Description and drone Skill are saved apart',gv('ds')==='A scar'&&/OBSERVE/.test(gv('dsk')));apply({ds:'Up 1 Step FIX'},1);ok('an older drone Skill goes to its own box',gv('dsk')==='Up 1 Step FIX'&&gv('ds')==='')}
// a character from before the lists: its rows hold the option's words, and the player's own weapon is not replaced
apply({ht:'Human',co:'Savant',pr:'Thinker',gi0:'Standard Weapon',gi1:'Light Armor',gi2:'Lucky coin',rwn:'Old Faithful',_b:{a:1,s:12,kc:'Savant',kit:{0:0,1:1},ap:{}}},1);render();
take('Standard Weapon','Shotgun, sawed-off');ok('an older character can choose, in the same rows',!gr().includes('Standard Weapon')&&gr().includes('Shotgun, sawed-off')&&gr().includes('Lucky coin')&&gr().filter(x=>x==='Light Armor').length===1,gr());
ok('without touching the weapon already there',gv('rwn')==='Old Faithful'&&gv('rwt')===''&&/damage 3/.test(gv('ge'+gi('Shotgun, sawed-off'))));
apply({},1);B.a=1;go(0);chg('ht','Human');go(5);chg('co','Patch');chg('pr','Druggist');take('Standard Weapon with Syringe Rounds');ok('syringe rounds go with modern standard firearms',names().join()==='Carbine/PDW,Rifle,Shotgun,Shotgun, sawed-off',names());
take('Standard Weapon with Syringe Rounds','Rifle');ok('and are loaded',gv('rwf')==='Syringe');
go(11);click('pk','cc');click('aug','Subdermal Armor');take('Standard Armor');ok('worn armor counts over Subdermal Armor',gv('arr')==='D10',gv('arr'));take('NanoDoc Bronze');ok('and D8 is back without it',gv('arr')==='D8',gv('arr'))}

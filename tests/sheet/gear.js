// Add gear checks: the core book's lists on the finished sheet (chapter 7, printed p.88 to 117).
const q=k=>document.querySelector('[data-k="'+k+'"]'),gv=k=>q(k).value,D=document.getElementById('gad'),open=()=>document.querySelector('#p2 [data-gear]').click();
const show=g=>{const e=D.querySelector('select');e.value=g;e.dispatchEvent(new Event('change',{bubbles:true}))},find=t=>{const e=D.querySelector('input');e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}))};
const cards=()=>[...D.querySelectorAll('.card')],names=()=>cards().map(b=>b.dataset.p),add=n=>{find(n);cards().find(b=>b.dataset.p===n).click()},said=()=>D.querySelector('.gm').textContent,undo=()=>D.querySelector('[data-g=undo]').click();
const text=n=>{find(n);return cards().find(b=>b.dataset.p===n).textContent};
window.TSSheet.apply({name:'Vex',co:'Active',pr:'Assassin',gi0:'Lucky coin'});
open();ok('Add gear opens the lists',D.open&&names().includes('Rifle')&&!names().includes('Knife'));
ok('every item has its own name',new Set(ALL.map(x=>x.n)).size===ALL.length,ALL.map(x=>x.n).filter((n,i,a)=>a.indexOf(n)!==i));
const count={'Ranged weapons':9,'Archaic ranged weapons':9,'Melee weapons':12,'Ready-made weapons':8,'Grenades':7,'Bulk explosives':5,'Armor':4,'Shields and harness':4,'Drones':13,'Personal vehicles':2,'Compact vehicles':3,'Midsize vehicles':3,'Heavy-Duty vehicles':4,'Equipment':24,'Archaic items':18,'Kits':6,'Food and drink':14,'Household and lifestyle':11,'Repair':9,'Medical':10,'Drugs':5};
ok('the lists are as long as the book\'s',GSETS.length===21&&GSETS.every(g=>ALL.filter(x=>x.g===g).length===count[g]),GSETS.map(g=>g+' '+ALL.filter(x=>x.g===g).length));
ok('everything but the datastation has a cost',ALL.filter(x=>!x.c).map(x=>x.n).join()==='Datastation',ALL.filter(x=>!x.c).map(x=>x.n));
ok('costs are the book\'s, also where the spec would say otherwise',[['Launcher','D10'],['Staff','D8'],['Bicycle/Byke®','D6'],['Sport Coupe/Muscle Car','D10'],['Tank/AFV','D12'],['Standard Armor','D10'],['Spy Drone','D10'],['Companion/Pet Drone','D6'],['Low-Yield Nuke','D12+']].every(([n,c])=>text(n).includes('cost '+c)),text('Staff'));
const cred=gv('cred');add('Rifle');ok('a weapon takes a free row and the empty box',gv('gi0')==='Lucky coin'&&gv('gi1')==='Rifle'&&gv('gs1')==='1'&&gv('rwt')==='Rifle'&&gv('rwd')==='3'&&gv('rwrg')==='Long'&&/row 2 and the Ranged weapon box/.test(said()),said());
ok('Cred is not touched',gv('cred')===cred);
add('Shotgun');ok('a second one keeps its numbers in its row',gv('rwt')==='Rifle'&&/damage 3, CT 2/.test(gv('ge2'))&&/box is taken/.test(said()),gv('ge2'));
undo();ok('Undo takes off the last one only',gv('gi2')===''&&gv('ge2')===''&&gv('gs2')===''&&gv('gi1')==='Rifle'&&!D.querySelector('[data-g=undo]'),said());
add('Smoke Grenade');ok('a grenade is one, weight 1',gv('gi2')==='Smoke Grenade'&&gv('gs2')==='1'&&!/D6 grenades/.test(gv('ge2')),gv('ge2'));
add('Spy Drone');ok('military gear can be added in play',gv('dt')==='Spy'&&gv('dMnvr')==='D12'&&gv('dRng')==='Ex',gv('dt'));
add('Tank/AFV');ok('and heavy-duty vehicles',gv('vt')==='Tank/AFV'&&gv('vHull')==='10'&&gv('vSize')==='Hd'&&gv('vc')==='12',gv('vt'));
add('Standard Armor');ok('armor fills its box',gv('ar')==='Standard Armor'&&gv('arr')==='D10');undo();ok('and Undo empties it',gv('ar')===''&&gv('arr')===''&&gv('ot')==='');
B.au=['Subdermal Armor'];subArmor();add('Partial Armor');ok('Subdermal Armor still gives at least D8 (p.77)',gv('ar')==='Partial Armor'&&gv('arr')==='D8',gv('arr'));undo();ok('also after Undo',gv('ar')===''&&gv('arr')==='D8'&&B.arr==='',gv('arr'));B.au=[];subArmor();
find('drone');ok('search looks in every list',names().includes('Medical Drone')&&names().length===13,names());find('zzz');ok('and says when nothing matches',/Nothing in the lists/.test(D.querySelector('.gl').textContent));
show('Kits');ok('choosing a list clears the search',names().length===6&&D.querySelector('input').value==='');
{const o=window.TSSheet.collect();ok('what was added is saved',JSON.parse(localStorage.getItem('terminal-state-sheet')).gi1==='Rifle'&&o.gi1==='Rifle')}
for(let i=5;i<10;i++)add('Map');ok('the last row can be used',gv('gi9')==='Map',gv('gi9'));add('Compass');ok('a full sheet says so and changes nothing',/All 10 Gear rows/.test(said())&&!upTo(10).some(i=>gv('gi'+i)==='Compass'),said());
D.querySelector('[data-g=close]').click();ok('Close closes it',!D.open);
// the builder leaves gear added here alone
window.TSSheet.apply({ht:'Human',co:'Savant',pr:'Thinker',_b:{a:1,s:12,kc:'Savant'}});open();add('Crossbow');ACT.kit('0|0');ACT.kp('0|0|0|Rifle');
ok('a builder pick does not replace it',gv('rwt')==='Crossbow'&&gv('gi0')==='Crossbow'&&gv('gi1')==='Rifle');chkCo();function chkCo(){setv('co','Tank');sync();ok('nor does a new concept remove it',gv('gi0')==='Crossbow'&&gv('gi1')===''&&gv('rwt')==='Crossbow',gv('gi0'))}
ok('it stays open until another character is loaded',D.open);window.TSSheet.apply({});ok('which closes it',!D.open);
showView('condensed');document.querySelector('#p0 [data-gear]').click();add('Knife');ok('the condensed view has it too, and shows the result',D.open&&/Melee \/ Knife/.test(document.getElementById('p0').textContent),document.getElementById('p0').textContent.slice(-300));D.close();showView('full');
// ready-made weapons, and the weapon window (p.87, 90, 92, 95, 96)
const edit=(k,at='#p1')=>document.querySelector(at+' [data-wpn='+k+']'),press=p=>D.querySelector('[data-a=wp][data-p="'+p+'"]').click(),body=()=>D.querySelector('.gl').textContent,fitted=()=>cards().filter(b=>b.classList.contains('on')).map(b=>b.dataset.p.slice(3)).join(),toast=()=>document.getElementById('gto');
window.TSSheet.apply({});ok('an empty box offers to choose a weapon',edit('rw').textContent==='Choose weapon'&&!document.querySelector('[data-rm]:not([hidden])'));
edit('rw').click();ok('from every ranged weapon in the book',D.open&&cards().length===22&&names().includes('new|Sniper Rifle')&&!names().includes('new|Knife'),cards().length);
press('new|Sniper Rifle');ok('the choice fills the box and a Gear row, and shows its upgrades',gv('rwt')==='Sniper Rifle'&&gv('rwa')==='D12'&&gv('rwrg')==='Extreme'&&gv('gi0')==='Sniper Rifle'&&gv('gs0')==='1'&&fitted()==='Lengthened,Silenced,Single Shot'&&/3 of 3/.test(body()),fitted());
press('up|Night Sight');ok('Night Sight goes on it, and a fourth upgrade is pointed out',gv('rwu')==='Lengthened, Silenced, Single Shot, Night Sight'&&/4 of 3/.test(body())&&/A Standard weapon holds 3/.test(body())&&gv('gi1')==='',body().slice(0,300));
press('up|Silenced');ok('pressing a fitted one takes it off',gv('rwu')==='Lengthened, Single Shot, Night Sight'&&/3 of 3/.test(body()),gv('rwu'));undo();ok('and Undo fits it again',gv('rwu')==='Lengthened, Silenced, Single Shot, Night Sight'&&/4 of 3/.test(body()));
press('up|Tactical');ok('Tactical makes room for it',/4 of 4/.test(body()),body().slice(0,200));press('up|Tactical');
press('up|Single Shot');press('up|Lengthened');ok('taking off a ready-made upgrade steps its number back',gv('rwa')==='D10'&&gv('rwam')==='D8'&&gv('rwrg')==='Long',gv('rwa')+gv('rwam')+gv('rwrg'));
q('rwu').value+=', Lucky charm';edit('rw').click();ok('an upgrade written by hand is listed, and can be taken off',/Lucky charm/.test(fitted()));press('up|Lucky charm');ok('without touching the rest',gv('rwu')==='Silenced, Night Sight',gv('rwu'));
// a second weapon: into the gear, into the box, and back with its upgrades
D.querySelector('[data-g=close]').click();open();add('Shotgun');ok('Add gear carries a second one',gv('gi1')==='Shotgun'&&gv('rwt')==='Sniper Rifle');setv('rwn','Widow');setv('rwb',true);
edit('rw').click();press('swap');ok('it is offered first, under In your gear',/In your gear/.test(body())&&names()[0]==='use|1',names()[0]);
{const was=JSON.stringify(collect());press('use|1');ok('they change places',gv('rwt')==='Shotgun'&&gv('rwu')===''&&gv('rwn')===''&&!q('rwb').classList.contains('on')&&gv('gi0')==='Sniper Rifle'&&/damage 3, CT 2.*Night Sight/.test(gv('ge0'))&&!/damage/.test(gv('ge1')),gv('ge0')+' / '+gv('ge1'));
undo();ok('Undo puts everything back',JSON.stringify({...JSON.parse(was),_b:0})===JSON.stringify({...collect(),_b:0}))}
press('swap');press('use|1');press('up|Durable');press('swap');press('use|0');ok('the first comes back with its upgrades, name and damage',gv('rwu')==='Silenced, Night Sight'&&gv('rwn')==='Widow'&&q('rwb').classList.contains('on')&&gv('ge0')===RDY.find(x=>x.n==='Sniper Rifle').fx&&/Durable/.test(gv('ge1')),gv('rwu')+gv('ge1'));
press('swap');press('new|Revolver');ok('one from the book takes its place, and its row',gv('rwt')==='Revolver'&&gv('gi0')==='Revolver'&&gv('gi1')==='Shotgun'&&gv('gi2')===''&&gv('rwn')===''&&!q('rwb').classList.contains('on'));
press('drop');ok('Remove weapon empties the box and the row',gv('rwt')===''&&gv('rwd')===''&&gv('gi0')===''&&gv('gs0')===''&&/In your gear/.test(body()));undo();ok('and can be undone',gv('rwt')==='Revolver'&&gv('gi0')==='Revolver');D.querySelector('[data-g=close]').click();
// what each upgrade changes, there and back
window.TSSheet.apply({});edit('rw').click();press('new|Rifle');press('up|Lengthened');press('up|Single Shot');ok('upgrades change the numbers they name',gv('rwrg')==='Extreme'&&gv('rwa')==='D12'&&gv('rwam')==='1');press('up|Single Shot');press('up|Lengthened');ok('and change them back',gv('rwrg')==='Long'&&gv('rwa')==='D10'&&gv('rwam')==='D8',gv('rwrg')+gv('rwa')+gv('rwam'));
edit('mw').click();press('new|Knux');press('up|Oversized');ok('Oversized: one size and one damage more',gv('mwsz')==='Standard'&&gv('mww')==='1'&&gv('mwd')==='3');press('up|Oversized');ok('and back',gv('mwsz')==='Light'&&gv('mww')==='½'&&gv('mwd')==='2',gv('mwsz')+gv('mww')+gv('mwd'));
edit('rw').click();press('swap');press('new|Crossbow');ok('a crossbow cannot be modified (p.90)',!cards().length&&/cannot be modified/.test(body()));press('swap');press('new|Spear');ok('a spear takes melee upgrades',names().includes('up|Vibro')&&!names().includes('up|Night Sight'));
D.close();open();find('night');ok('Add gear points to the weapon for an upgrade',/Night Sight is a weapon upgrade/.test(body())&&!!D.querySelector('[data-g=edit][data-p=rw]'));D.querySelector('[data-g=edit]').click();ok('and opens it',/^RANGED/.test(D.querySelector('.gh').textContent));D.close();open();ok('Add gear is itself again',/^ADD GEAR/.test(D.querySelector('.gh').textContent)&&names().includes('Rifle'));
// the × beside a Gear row
add('Standard Armor');add('Map');D.close();{const rm=n=>document.querySelector('#p2 [data-rm="'+upTo(10).find(i=>gv('gi'+i)===n)+'"]').click();
rm('Map');ok('× removes the row, with Undo',!upTo(10).some(i=>gv('gi'+i)==='Map')&&/Removed Map/.test(toast().textContent));toast().querySelector('button').click();ok('which brings it back',upTo(10).some(i=>gv('gi'+i)==='Map')&&!toast().textContent);
rm('Standard Armor');ok('and the box of what is in one',gv('ar')===''&&gv('arr')==='',gv('ar')+gv('arr'));rm('Spear');ok('a weapon too',gv('rwt')===''&&edit('rw').textContent==='Choose weapon'&&gv('mwt')==='Knux')}
showView('condensed');ok('the condensed view has the same buttons',edit('mw','#p0').textContent==='Edit weapon'&&!edit('rw','#p0')&&document.querySelectorAll('#p0 [data-rm]').length===2);edit('mw','#p0').click();press('drop');D.close();ok('and shows the result',!edit('mw','#p0')&&!/Knux/.test(document.getElementById('p0').textContent));showView('full');
// a kit option that names a kind of gear, still open on a finished sheet
const lab=()=>document.querySelector('#p2 [data-gear]').textContent;
window.TSSheet.apply({ht:'Human',co:'Ghost',pr:'Courier',gi0:'Light or Standard Weapon',gi1:'Lucky coin',_b:{a:1,s:13,kit:{0:0,1:1}}});recalc();
ok('a sheet from before the lists says there is something to choose',lab()==='Add gear (1 to choose)',lab());
open();ok('and opens on it',names().includes('0|0|0|Sniper Rifle')&&names().includes('0|0|0|Knife')&&!names().includes('Rifle'),names().length);
cards().find(b=>b.dataset.p==='0|0|0|Sniper Rifle').click();ok('the choice replaces the words, and gear the player dropped does not come back',gv('gi0')==='Sniper Rifle'&&gv('rwt')==='Sniper Rifle'&&gv('gi1')==='Lucky coin'&&gv('gi2')===''&&lab()==='Add gear'&&names().includes('Rifle'),gv('gi0')+lab()+said());
window.TSSheet.apply({ht:'Human',co:'Ghost',pr:'Courier',gi0:'My old rifle',_b:{a:1,s:13,kit:{0:0}}});recalc();ok('words the player changed are not asked about',lab()==='Add gear',lab());
window.TSSheet.apply({ht:'Human',co:'Patch',pr:'Doctor',gi3:'Assorted Drugs & Antitoxins (2D6 doses)',ge3:'2D6 doses',_b:{a:1,s:13,kit:{3:0}}});recalc();open();
{const pick=n=>cards().find(b=>b.dataset.p==='3|0|0|'+n).click();pick('Antitoxin');ok('assorted drugs take more than one',lab()==='Add gear (1 to choose)'&&/Pick again/.test(said()),said());pick('LuSiD (Stims)');
ok('and make one row',upTo(10).filter(i=>gv('gi'+i)).length===1&&gv('gi0')==='Assorted Drugs & Antitoxins (2D6 doses)'&&gv('ge0')==='2D6 doses: LuSiD (Stims), Antitoxin',gv('ge0')+lab())}
window.TSSheet.apply({});localStorage.clear();

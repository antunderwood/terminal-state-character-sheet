// Add gear checks: the core book's lists on the finished sheet (chapter 7, printed p.88 to 117).
const q=k=>document.querySelector('[data-k="'+k+'"]'),gv=k=>q(k).value,D=document.getElementById('gad'),open=()=>document.querySelector('#p2 [data-gear]').click();
const show=g=>{const e=D.querySelector('select');e.value=g;e.dispatchEvent(new Event('change',{bubbles:true}))},find=t=>{const e=D.querySelector('input');e.value=t;e.dispatchEvent(new Event('input',{bubbles:true}))};
const cards=()=>[...D.querySelectorAll('.card')],names=()=>cards().map(b=>b.dataset.p),add=n=>{find(n);cards().find(b=>b.dataset.p===n).click()},said=()=>D.querySelector('.gm').textContent,undo=()=>D.querySelector('[data-g=undo]').click();
const text=n=>{find(n);return cards().find(b=>b.dataset.p===n).textContent};
window.TSSheet.apply({name:'Vex',co:'Active',pr:'Assassin',gi0:'Lucky coin'});
open();ok('Add gear opens the lists',D.open&&names().includes('Rifle')&&!names().includes('Knife'));
ok('every item has its own name',new Set(ALL.map(x=>x.n)).size===ALL.length,ALL.map(x=>x.n).filter((n,i,a)=>a.indexOf(n)!==i));
const count={'Ranged weapons':9,'Archaic ranged weapons':9,'Melee weapons':12,'Grenades':7,'Bulk explosives':5,'Armor':4,'Shields and harness':4,'Drones':13,'Personal vehicles':2,'Compact vehicles':3,'Midsize vehicles':3,'Heavy-Duty vehicles':4,'Equipment':24,'Archaic items':18,'Kits':6,'Food and drink':14,'Household and lifestyle':11,'Repair':9,'Medical':10,'Drugs':5};
ok('the lists are as long as the book\'s',GSETS.length===20&&GSETS.every(g=>ALL.filter(x=>x.g===g).length===count[g]),GSETS.map(g=>g+' '+ALL.filter(x=>x.g===g).length));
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
window.TSSheet.apply({});localStorage.clear();

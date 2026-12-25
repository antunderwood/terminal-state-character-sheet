// Sheet checks (derived values, overrides, toggles), run by run.mjs inside the sheet page.

const q=k=>document.querySelector('[data-k="'+k+'"]'),gv=k=>q(k).value;
const set=(k,x)=>{q(k).value=x;q(k).dispatchEvent(new Event('input',{bubbles:true}))};
const tgl=k=>q(k).click();
localStorage.clear();
set('ht','Human');set('ss','Corp');set('co','Hacker');set('ab','Denial of Service');set('pr','Decoder');
ok('rep 6',gv('rep')=='6',gv('rep'));ok('rating D8',gv('rat')=='D8',gv('rat'));ok('cred D8',gv('cred')=='D8',gv('cred'));
ok('cp 5',gv('cp')=='5',gv('cp'));ok('fw 6',gv('fw')=='6',gv('fw'));ok('dmz -3',gv('dmz')=='-3',gv('dmz'));
ok('datamine D10',gv('datamine')=='D10',gv('datamine'));ok('fix D8',gv('fix')=='D8',gv('fix'));ok('observe D6 (free steps not auto)',gv('observe')=='D6',gv('observe'));
ok('to choose note',document.getElementById('bgn').textContent.includes('two free skill steps'),document.getElementById('bgn').textContent);
set('hp','9');set('bodym','D10');ok('hp sticky',gv('hp')=='9',gv('hp'));set('hp','');ok('hp restored',gv('hp')!='9'&&gv('hp')!='',gv('hp'));
set('fix','D12');set('pr','Hijacker');ok('skill edit kept',gv('fix')=='D12',gv('fix'));ok('D12 warning',document.getElementById('warn').textContent.includes('FIX D12'),document.getElementById('warn').textContent);
set('ld','Tailor-made/Custom (3)');ok('tailor rep 7',gv('rep')=='7',gv('rep'));ok('tailor cred stays D8',gv('cred')=='D8',gv('cred'));
set('cred','D6');set('rep','12');ok('cred sticky D6',gv('cred')=='D6',gv('cred'));ok('cp follows rep (4+2+0)',gv('cp')=='6',gv('cp'));
set('tgh','2');set('hp','');ok('tough +2',gv('hp')==String(Math.floor((10+8)/4)+2),gv('hp'));
set('as0','1/2');set('as1','1');ok('alu',document.getElementById('alu').textContent.startsWith('Used 1.5 / '),document.getElementById('alu').textContent);
set('as2','20');ok('alu over',document.getElementById('alu').textContent.includes('OVER'),document.getElementById('alu').textContent);
const mr=Math.random;Math.random=()=>0.99;set('ht','Neo');document.getElementById('roll').click();ok('roll 10+2 Elite',gv('ss')=='Elite',gv('ss'));
Math.random=()=>0;set('ht','Ringer');document.getElementById('roll').click();ok('roll 1-1 Exile',gv('ss')=='Exile',gv('ss'));Math.random=mr;
ok('ringer caste enabled',!q('rc').closest('.ln').classList.contains('off'));set('rc','Labor');ok('caste note',document.getElementById('bgn').textContent.includes('Backup Organs'));
set('ht','Human');ok('caste disabled',q('rc').closest('.ln').classList.contains('off'));
set('co','Hacker');set('ab','Mandatory Upgrade');set('ss','Punk');tgl('st0');tgl('cc0');tgl('cc1');document.getElementById('ns').click();
const styles=()=>[...Array(10).keys()].filter(i=>q('st'+i).classList.contains('on')).length,session=()=>{document.getElementById('ns').click();return styles()};
ok('Style starts the session at 2, whatever it was (p.55)',styles()==2,styles());
set('ld','Designer (2)');ok('Designer +1 Style (p.54)',session()==3,styles());set('ld','Secondhand/Refurb (0)');ok('Secondhand -1 Style',session()==1,styles());set('ld','Tailor-made/Custom (3)');
set('au0','Datalink Upgrade (rare)');ok('rare datalink +1 Style (p.78)',session()==3,styles());set('au0','');
tgl('pdx');session();ok('Pride back each session (p.31)',!q('pdx').classList.contains('on'));ok('cc cleared',!q('cc0').classList.contains('on'));
set('co','Errant');set('ab','Thick Skinned');ok('armour D6',gv('arr')=='D6',gv('arr'));
set('ls','Moderate D8 (2)');tgl('nor');ok('nor in cost',document.getElementById('lsc').textContent.startsWith('Lifestyle cost 10'),document.getElementById('lsc').textContent);
confirm=()=>false;document.getElementById('ra').click();ok('Recalculate asks first',JSON.parse(localStorage.getItem('terminal-state-sheet'))._ov.length>0);confirm=()=>true;document.getElementById('ra').click();ok('rerun clears ov',!JSON.parse(localStorage.getItem('terminal-state-sheet'))._ov.length);
const sv=JSON.parse(localStorage.getItem('terminal-state-sheet'));ok('persist ov key',Array.isArray(sv._ov));

// Rules check of December 2026. Expected values are from the core book.
{const base={_v:1,ht:'Human',ss:'Punk',co:'Hacker',pr:'Decoder',body:'D8',bodym:'D8',flex:'D8',flexm:'D8',tech:'D8',techm:'D8',cool:'D8',coolm:'D8',rep:'4',rat:'D6',cred:'D6'};
TSSheet.apply({...base,hp:'4',rs:'4',fw:'4',gcc:'8'});
set('au0','Backup Organs');ok('Backup Organs +2 Health (p.81)',gv('hp')=='6',gv('hp'));
set('au1','Mind-Body Bridge');ok('Mind-Body Bridge +2 Resolve (p.80)',gv('rs')=='6',gv('rs'));
set('au2','Hidden Compartments (consumer)');set('au3','Exoskeleton (military)');ok('two augments +4 Carrying Capacity (p.77)',gv('gcc')=='12',gv('gcc'));
set('gi0','Military DataLink Upgrade');ok('military datalink +1 Firewall (p.78)',gv('fw')=='5',gv('fw'));
set('au0','');ok('taking an augment off takes its Health off',gv('hp')=='4',gv('hp'));
TSSheet.apply({...base,hp:'4',rs:'4',fw:'4',gcc:'8',au0:'Backup Organs'});ok('an older sheet gets the missing Health',gv('hp')=='6'&&gv('rs')=='4',gv('hp'));
TSSheet.apply({...base,hp:'9',au0:'Backup Organs'});ok('a number the app did not fill in is left alone',gv('hp')=='9',gv('hp'));
TSSheet.apply({...base,hp:'4',au0:'Backup Organs',_ov:['hp']});ok('a hand-edited Health is left alone',gv('hp')=='4',gv('hp'));
TSSheet.apply({...base,rep:'10',cred:'D10'});set('ls','Luxe D12 (6)');set('la','Luxury dwell (6)');ok('Cred down 1 Step for each point over Rep, to 0 (p.55)',gv('cred')=='D6',gv('cred'));
set('la','Corporate dwell (4)');ok('Cred back within Rep',gv('cred')=='D10',gv('cred'));
set('ss','Elite');set('rep','10');set('la','Luxury dwell (6)');ok('Elite gets a Step of lifestyle (p.53)',document.getElementById('lsc').textContent.startsWith('Lifestyle cost 10 ')&&gv('cred')=='D10',document.getElementById('lsc').textContent);
{const h=gv('ht');set('ht','Neo');ok('an Elite Neo has spent that Step on the conversion debt (p.16)',document.getElementById('lsc').textContent.startsWith('Lifestyle cost 12 '),document.getElementById('lsc').textContent);set('ht',h)}
const mr=Math.random,cost=()=>{document.getElementById('nc').click();return gv('cdn')+' '+gv('cred')+' '+document.getElementById('colr').textContent};
Math.random=()=>0;ok('two 1s cost 2 Steps for the scenario (p.55)',cost().startsWith('2 D6 '),cost());
Math.random=()=>.9;set('sub','Consumer (1)');ok('new gear waits for the next Cost of Living',gv('cred')=='D6',gv('cred'));
const c1=cost();ok('new gear above Rep costs 1 Step, and is then paid',c1.startsWith('1 D8 ')&&gv('sub')==='',c1);
const c2=cost();ok('the next scenario starts clean',c2.startsWith(' D10 '),c2);Math.random=mr;
TSSheet.apply({...base,ab:'Mandatory Upgrade',ta:'Interface, Calculated Shot, Educated, Eagle-Eyed',au0:'Subdermal Armor (consumer)',au1:'Muscle Memory Suite (military)',au2:'Joint Locks'});
const pk=TSSheet.perks;
ok('talents name the attribute to swap to (p.68)',pk.swaps.shoot[0].att==='tech'&&pk.swaps.observe[0].att==='body',pk.swaps);
ok('push twice covers TECH, FORCE and AGILITY',pk.twice.join()==='tech,force,agility',pk.twice);
ok('Subdermal Armor weighs on every FLEX roll (p.80)',pk.up.flex[0].n===-1&&document.getElementById('tg_shoot').textContent==='\u21931',pk.up);
ok('a bonus that depends on the moment is only a reminder',document.getElementById('tg_force').textContent==='(\u21911)'&&!pk.up.force,pk.may);
localStorage.clear()}

// Dice are filled by size, on the sheet, in the builder and in the condensed view, whichever way the value changes
{const S=k=>document.querySelector('[data-k="'+k+'"]'),bg=(e,p)=>getComputedStyle(e,p).backgroundColor,F={D6:'rgb(255, 255, 255)',D8:'rgb(181, 231, 251)',D10:'rgb(0, 174, 239)',D12:'rgb(17, 17, 17)'};
apply({ht:'Ringer',co:'Hacker'});for(const d of DICE){S('fix').value=d;onEdit('fix');ok('the sheet fills a '+d,bg(S('fix'))===F[d],bg(S('fix')))}
const host=(id,h)=>{const e=document.getElementById(id),x=document.createElement('div');x.innerHTML=h;e.append(x);const r=bg(x.firstChild,'::before');x.remove();return r};
for(const d of DICE){ok('the builder fills a '+d,host('bld',dv(d))===F[d],host('bld',dv(d)));ok('the condensed view fills a '+d,host('p0',die(d))===F[d],host('p0',die(d)))}
S('fix').disabled=true;ok('a die keeps its full colour when Play mode disables it',getComputedStyle(S('fix')).opacity==='1',getComputedStyle(S('fix')).opacity);S('fix').disabled=false;
// and every hexagon has six equal sides, outline and fill, within a twentieth
const even=(w,h)=>{const [a,b]=w<h?[w,h]:[h,w];return Math.abs(Math.hypot(a/2,b/4)/(b/2)-1)<.05},px=(e,p)=>{const c=getComputedStyle(e,p);return even(parseFloat(c.width),parseFloat(c.height))};
{const all=[...document.querySelectorAll('.hx')].filter(e=>e.offsetWidth),bad=all.filter(e=>!px(e)||!(e.classList.contains('tg')?px(e,'::after'):px(e.firstElementChild)));ok('every hexagon on the sheet is even sided',all.length>50&&!bad.length,bad.map(e=>e.className))}
{const open=document.body.className;document.getElementById('bld').classList.add('open');document.body.classList.add('brief');
for(const [id,h] of [['bld',dv('D8')],['p0',die('D8')],['p0','<div class="big">'+die('D8')+'</div>'],['p0','<div class="v0">'+die('5')+'</div>']]){const x=document.createElement('div');x.innerHTML=h;document.getElementById(id).append(x);const e=x.querySelector('.dv,.die');ok('an even sided die in '+id,px(e)&&px(e,'::before'),[getComputedStyle(e).width,getComputedStyle(e).height]);x.remove()}
document.getElementById('bld').classList.remove('open');document.body.className=open}
apply({});localStorage.clear()}

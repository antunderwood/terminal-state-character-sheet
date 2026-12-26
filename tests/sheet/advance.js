// Spending AP on advances. Costs and limits are from the core book, p.274, with the skill scale of T.4.0.1 (p.58).
const q=k=>document.querySelector('[data-k="'+k+'"]'),gv=k=>q(k).value,D=document.getElementById('adv');
const cards=()=>[...D.querySelectorAll('.card')],one=p=>cards().find(b=>b.dataset.p===p),kind=k=>D.querySelector('.ks [data-p='+k+']').click(),said=()=>D.querySelector('.gm').textContent,undo=()=>D.querySelector('[data-v=undo]').click();
const open=()=>document.querySelector('#p1 [data-adv]').click(),close=()=>D.close();
// A Sniper: key attribute FLEX. Health (8+8)/4, Resolve (8+8)/4, Firewall (8+8)/4, AL and CC (8+8)/2
const SN={ap:'100',ht:'Human',ss:'Punk',co:'Active',ab:'Trick Shot',pr:'Sniper',ta:'Bullseye, Sharpshooter',body:'D8',bodym:'D8',flex:'D8',flexm:'D8',tech:'D8',techm:'D8',cool:'D8',coolm:'D8',rep:'4',shoot:'D10',fix:'D6',heal:'D12',hp:'4',rs:'4',fw:'4',al:'8',gcc:'8',cp:'2'};
const put=o=>window.TSSheet.apply({...SN,...o});
put({ap:'4'});ok('the sheet says how much AP there is to spend',[...document.querySelectorAll('#p1 [data-adv],.bar [data-adv]')].map(b=>b.textContent).join()==='Spend AP (4),Spend AP (4)');
open();ok('with 4 AP a skill cannot be raised, and it says why',D.open&&one('fix').disabled&&/Needs 1 more AP/.test(one('fix').textContent),one('fix').textContent);
D.querySelector('[data-v=more]').click();ok('AP from a Referee can be added in Play mode',gv('ap')==='5'&&!one('fix').disabled);
one('fix').click();ok('a skill goes up one Step for 5 AP',gv('fix')==='D8'&&gv('ap')==='0'&&/FIX is now D8, for 5 AP/.test(said()),[gv('fix'),gv('ap'),said()]);
undo();ok('and Undo gives both back',gv('fix')==='D6'&&gv('ap')==='5'&&/Undone/.test(said()));
ok('a D12 skill is as high as it goes, with any AP',one('heal').disabled&&/D12 is the highest/.test(one('heal').textContent));close();
put();open();kind('at');
const cost=p=>parseInt(one(p).querySelector('em').textContent,10);
ok('D8 to D10 costs 30 AP',cost('body')===30&&cost('flex')===30,one('body').textContent);
one('body').click();ok('BODY D10: Health, Augmentation Limit and Carrying Capacity follow',gv('bodym')==='D10'&&gv('body')==='D10'&&gv('ap')==='70'&&gv('hp')==='4'&&gv('al')==='9'&&gv('gcc')==='9'&&/Augmentation Limit 9/.test(said()),[gv('hp'),gv('al'),gv('gcc'),said()]);
ok('only the key attribute reaches D12 (p.51)',one('body').disabled&&/key attribute, FLEX/.test(one('body').textContent));
one('flex').click();ok('Health is (10 + 10) / 4',gv('hp')==='5'&&gv('ap')==='40',gv('hp'));ok('D10 to D12 costs 36 AP',cost('flex')===36);one('flex').click();ok('and the key attribute can go there',gv('flexm')==='D12'&&gv('ap')==='4');close();
put({cool:'D6',coolm:'D6'});open();kind('at');ok('D6 to D8 costs 24 AP',cost('cool')===24);close();
put({hp:'6',_ov:['hp']});open();kind('at');one('body').click();ok('a Health the player set does not move when the rules leave it',gv('hp')==='6');one('flex').click();ok('and moves by 1 when the rules add 1',gv('hp')==='7',gv('hp'));close();
// abilities: the second is 10 AP, the third 15
put();open();kind('ab');ok('the second ability costs 10 AP',one('Trick Shot').disabled&&cost('Target Practice')===10,one('Target Practice').textContent);
one('Target Practice').click();ok('it is kept with the talents, and counts in rolls',gv('ab')==='Trick Shot'&&/Target Practice/.test(gv('ta'))&&window.TSSheet.perks.up.shoot.some(x=>x.name==='Target Practice')&&gv('ap')==='90',gv('ta'));
ok('the third costs 15 AP',cost('Hit the Mark')===15);close();
put({co:'Hacker',pr:'Decoder',ab:'System Overload',ta:'Interface, Code Slinger'});open();kind('ab');one('Denial of Service').click();ok('a bought Denial of Service adds 2 Firewall',gv('fw')==='6',gv('fw'));close();
put({co:'Factor',pr:'Fixer',ab:'I Got a Guy',ta:'Network, Connected'});open();kind('ab');one('Legitimate Business').click();ok('a bought Legitimate Business adds 3 Contact Pool',gv('cp')==='5',gv('cp'));close();
put({co:'Idol',pr:'Facade',ab:'Rabid Fanbase',ta:'Fame',rep:'4',cred:'D6'});open();kind('ab');one('Cult of Personality').click();ok('a bought Cult of Personality adds 2 Rep, and Cred follows',gv('rep')==='6'&&gv('cred')==='D8',[gv('rep'),gv('cred')]);close();
// talents
put();open();kind('pt');ok('a talent of another profession is 5 AP, one you have is not on offer',cost('Lucky')===5&&one('Sharpshooter').disabled&&!one('Bullseye'));one('Lucky').click();ok('it joins the talents',/, Lucky$/.test(gv('ta'))&&gv('ap')==='95'&&one('Lucky').disabled);
one('Melee Expert').click();ok('Melee Expert asks for the weapon first',gv('ap')==='95'&&/which weapon/.test(D.textContent)&&!one('Melee Expert (Rifle)'));one('Melee Expert (Knife)').click();ok('and is bought for it',/Melee Expert \(Knife\)/.test(gv('ta'))&&gv('ap')==='90');
one('Melee Expert').click();ok('once for each weapon (p.70)',one('Melee Expert (Knife)').disabled&&!one('Melee Expert (Axe)').disabled);D.querySelector('[data-v=back]').click();
kind('gt');one('Tough').click();one('Tough').click();ok('Tough can be taken twice, for 2 Health',gv('tgh')==='2'&&gv('hp')==='6'&&gv('ta').match(/Tough/g).length===1&&/Taken 2 times/.test(one('Tough').textContent),[gv('tgh'),gv('hp'),gv('ta')]);close();
// loaded again, and with the fields locked as in Play mode
const kept=window.TSSheet.collect();window.TSSheet.apply(kept);ok('what was bought stays when the sheet is opened again',gv('hp')==='6'&&/Lucky/.test(gv('ta')));
q('fix').disabled=true;q('ap').readOnly=true;open();kind('sk');one('fix').click();ok('it works while the fields are locked',gv('fix')==='D8'&&gv('ap')==='75',[gv('fix'),gv('ap')]);q('fix').disabled=false;q('ap').readOnly=false;close();
// the builder keeps what was bought
apply({ht:'Human',ss:'Punk',ap:'60',_b:{a:1}});setv('co','Active');setv('pr','Sniper');setv('ab','Trick Shot');stepAt('flex',1);sync();const f0=gv('flexm'),s0=gv('stealth');
open();kind('at');one('flex').click();kind('sk');one('stealth').click();kind('gt');one('Nimble').click();close();const f1=gv('flexm'),s1=gv('stealth');sync();ok('going back to the builder keeps advances',f1!==f0&&s1!==s0&&gv('flexm')===f1&&gv('stealth')===s1&&/Nimble/.test(gv('ta')),[f0,f1,gv('flexm'),s0,s1,gv('stealth'),gv('ta')]);
{const b=copy(collect()._b);open();kind('sk');one('fix').click();undo();ok('Undo leaves the builder choices as they were',JSON.stringify(collect()._b)===JSON.stringify(b),collect()._b);close()}
// Rep changed by a debrief while the sheet was shut
put({rep:'10',cred:'D6',_cred:true,_ov:['rep']});ok('Cred follows a Rep a debrief changed',gv('cred')==='D10'&&window.TSSheet.collect()._cred===undefined,gv('cred'));
showView('condensed');ok('the condensed view shows the AP and spends it too',/AP 100/.test(document.getElementById('p0').textContent)&&!!document.querySelector('#p0 [data-adv]'));document.querySelector('#p0 [data-adv]').click();ok('from there',D.open);close();showView('full');
apply({});localStorage.clear();

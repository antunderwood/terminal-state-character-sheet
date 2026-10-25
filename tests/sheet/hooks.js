// Host hook checks: window.TSSheet.collect, apply, onChange and the saved schema version.
const q=k=>document.querySelector('[data-k="'+k+'"]'),gv=k=>q(k).value;
const set=(k,x)=>{q(k).value=x;q(k).dispatchEvent(new Event('input',{bubbles:true}))};
const H=window.TSSheet,json=o=>JSON.stringify(o),BL=document.getElementById('bld');
ok('hooks are exposed',!!H&&typeof H.collect==='function'&&typeof H.apply==='function'&&typeof H.onChange==='function');
localStorage.clear();confirm=()=>true;H.apply({});
// round trip
document.getElementById('bb').click();ACT.go(0);render();BL.querySelector('[data-a="rollht"]').click();
set('name','Vex');set('ht','Human');set('ss','Corp');set('co','Hacker');set('pr','Decoder');set('hp','3');q('st0').click();q('cc1').click();
const s1=H.collect();
ok('collect holds sheet values',s1.name==='Vex'&&s1.co==='Hacker'&&s1.hp==='3'&&s1.st0===true&&s1._b.a===1,s1.name);
H.apply({});ok('apply empty clears sheet',gv('name')===''&&!q('st0').classList.contains('on'));
H.apply(s1);ok('apply then collect round-trips',json(H.collect())===json(s1));
H.apply(JSON.parse(json(s1)));ok('round trip survives a JSON copy',json(H.collect())===json(s1));
const c=H.collect();c.name='Mutated';c._b.at.x=9;ok('collect returns a copy',gv('name')==='Vex'&&!('x' in B.at));
const inp=JSON.parse(json(s1));H.apply(inp);B.at.tech=2;ok('apply does not alias the input',!('tech' in inp._b.at));
// change notification
let n=0,seen;const off=H.onChange(()=>{n++;seen=H.collect()});
const fires=(name,f)=>{n=0;f();ok(name,n>=1,n)};
fires('fires after an edit',()=>set('name','Rook'));ok('edit is applied when notified',seen.name==='Rook',seen.name);
fires('fires after a toggle',()=>q('st3').click());ok('toggle is applied when notified',seen.st3===true);
fires('fires after a builder action',()=>{ACT.go(0);render();BL.querySelector('[data-a="rollht"]').click()});
fires('fires on the status roll button',()=>document.getElementById('roll').click());
n=0;H.apply(s1);ok('apply does not notify',n===0,n);
off();n=0;set('name','Quiet');ok('unsubscribe stops notifications',n===0,n);
H.onChange(()=>{throw new Error('bad host')});let n2=0;H.onChange(()=>n2++);set('name','Safe');
ok('a failing listener does not break save or others',n2===1&&JSON.parse(localStorage.getItem('terminal-state-sheet')).name==='Safe',n2);
// schema version
ok('collect includes schema version 1',H.collect()._v===1,H.collect()._v);
set('name','Saved');ok('saved JSON includes schema version',JSON.parse(localStorage.getItem('terminal-state-sheet'))._v===1);
// tolerant loading
const loads=(name,o)=>{let e;try{H.apply(o)}catch(x){e=x}ok(name,!e,e&&e.message)};
loads('loads state without a version',{name:'Old',co:'Hacker'});ok('unversioned state values applied',gv('name')==='Old'&&gv('co')==='Hacker');
ok('unversioned state is saved as version 1',H.collect()._v===1);
loads('loads state with unknown fields',{name:'Odd',zzz:1,_future:{a:[1]},_v:99});ok('unknown fields ignored, known applied',gv('name')==='Odd'&&!('zzz' in H.collect()));
loads('loads state with missing fields',{name:'Few'});ok('missing fields blank',gv('name')==='Few'&&gv('co')===''&&!q('st0').classList.contains('on'));
loads('loads partial builder state',{name:'B',_b:{a:1}});ok('builder defaults filled',B.a===1&&typeof B.at==='object'&&Array.isArray(B.au)&&B.s===0);
loads('loads null',null);loads('loads undefined',undefined);loads('loads empty object',{});

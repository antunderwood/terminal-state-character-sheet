// File checks: "Save to file" and "Load from file" accept what the app exports and imports.
// The app stores a sheet as saved and exports it unchanged, so a file is JSON.stringify of a collect() object.
// Loading is asynchronous (File.text), so these checks finish through a promise chain that the runner waits for.
const q=k=>document.querySelector('[data-k="'+k+'"]'),gv=k=>q(k).value,fi=document.getElementById('fi');
const load=async obj=>{const dt=new DataTransfer();dt.items.add(new File([typeof obj==='string'?obj:JSON.stringify(obj)],'c.terminal-state.json',{type:'application/json'}));const before=JSON.stringify(window.TSSheet.collect());fi.files=dt.files;fi.onchange();for(let i=0;i<200&&JSON.stringify(window.TSSheet.collect())===before;i++)await new Promise(r=>setTimeout(r,20));await new Promise(r=>setTimeout(r,50))}; // wait for the async file read to change the sheet, not a fixed delay
localStorage.clear();confirm=()=>true;window.alert=m=>{ALERTS.push(m)};const ALERTS=[];
window.TSSheet.apply({});
q('name').value='Vex';q('name').dispatchEvent(new Event('input',{bubbles:true}));q('co').value='Hacker';q('co').dispatchEvent(new Event('input',{bubbles:true}));q('st0').click();
// export: capture the Blob that Save to file would download
let blob;const mk=URL.createObjectURL;URL.createObjectURL=b=>{blob=b;return 'blob:x'};HTMLAnchorElement.prototype.click=function(){};
document.getElementById('exp').click();URL.createObjectURL=mk;
const done=blob.text().then(async t=>{
  const exported=JSON.parse(t);
  ok('exported file is the sheet state, schema version included',exported._v===1&&exported.name==='Vex'&&exported.st0===true,exported._v);
  ok('exported file holds no app internals',!('rev' in exported)&&!('id' in exported)&&!('token' in exported)&&!('editLink' in exported));
  window.TSSheet.apply({});ok('sheet is blank before loading',gv('name')==='');
  await load(t);
  ok('Load from file accepts an exported file',gv('name')==='Vex'&&gv('co')==='Hacker'&&q('st0').classList.contains('on')&&!ALERTS.length,ALERTS);
  ok('exported file round-trips',JSON.stringify(window.TSSheet.collect())===JSON.stringify(exported));
  // a file saved before the schema version existed
  window.TSSheet.apply({});
  await load({name:'Old Timer',co:'Hacker',hp:'5',st1:true});
  ok('Load from file accepts a file without a schema version',gv('name')==='Old Timer'&&gv('co')==='Hacker'&&q('st1').classList.contains('on')&&!ALERTS.length,ALERTS);
  ok('an unversioned file is saved as the current version',window.TSSheet.collect()._v===1);
});
window.PENDING=(window.PENDING||[]).concat(done.catch(e=>RES.push('FAIL files.js '+e.message)));

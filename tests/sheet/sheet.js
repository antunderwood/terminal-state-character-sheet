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
ok('style +2',[...Array(10).keys()].filter(i=>q('st'+i).classList.contains('on')).length==3);ok('cc cleared',!q('cc0').classList.contains('on'));
set('co','Errant');set('ab','Thick Skinned');ok('armour D6',gv('arr')=='D6',gv('arr'));
set('ls','Moderate D8 (2)');tgl('nor');ok('nor in cost',document.getElementById('lsc').textContent.startsWith('Lifestyle cost 10'),document.getElementById('lsc').textContent);
document.getElementById('ra').click();ok('rerun clears ov',!JSON.parse(localStorage.getItem('terminal-state-sheet'))._ov.length);
const sv=JSON.parse(localStorage.getItem('terminal-state-sheet'));ok('persist ov key',Array.isArray(sv._ov));
{const i=q('name'),lab=i.closest('.ln'),cs=getComputedStyle(i);
const lum=c=>{const [r,g,b]=c.match(/\d+/g).map(Number).map(v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*r+.7152*g+.0722*b};
const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
ok('name is a large neon green heading',parseFloat(cs.fontSize)>=20&&cs.color=='rgb(57, 255, 20)',[cs.fontSize,cs.color]);
ok('name green has 4.5:1 contrast on its plate',cr(cs.color,getComputedStyle(lab).backgroundColor)>=4.5,[cs.color,getComputedStyle(lab).backgroundColor]);
ok('name has a placeholder prompt',!!i.placeholder);
ok('name label kept for readers',!!lab.querySelector('b')&&lab.querySelector('b').textContent.includes('Name/Handle'));
set('name','A very long handle that keeps going and going well past the end of the title bar');
ok('long name stays inside the title bar',lab.scrollWidth<=lab.clientWidth+1&&lab.getBoundingClientRect().right<=document.getElementById('p1').getBoundingClientRect().right+1,[lab.scrollWidth,lab.clientWidth]);
ok('name round-trips via collect and apply',(()=>{const c=TSSheet.collect();TSSheet.apply(Object.assign({},c,{name:'Zed'}));return TSSheet.collect().name=='Zed'})());}

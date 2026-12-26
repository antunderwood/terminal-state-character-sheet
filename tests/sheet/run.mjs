// Runs the sheet checks in headless Chrome: node tests/sheet/run.mjs
// Copies the sheet to a temp dir, appends each check file as a script, dumps the DOM and reads PASS/FAIL lines.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const here=dirname(fileURLToPath(import.meta.url)),root=join(here,'..','..');
const CHROME=process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FILES=['sheet.js','hooks.js','builder.js','gear.js','advance.js','condensed.js','files.js']; // sheet first: it expects a fresh page
const html=readFileSync(join(root,'terminal-state-character-sheet.html'),'utf8');
const wrap=f=>`<script>(function(){try{\n${readFileSync(join(here,f),'utf8')}\n}catch(e){RES.push('ERROR ${f} '+e.message+' '+e.stack)}})()</script>`;
const head=`<script>const RES=[],ok=(n,c,x)=>RES.push((c?'PASS ':'FAIL ')+n+(c?'':' got '+JSON.stringify(x)));</script>`;
const tail=`<script>Promise.all(window.PENDING||[]).then(()=>{document.getElementById('out').textContent=RES.join('\\n')})</script>`;
const dir=mkdtempSync(join(tmpdir(),'tssheet-'));
try{
  writeFileSync(join(dir,'sheet.html'),html.replace('</body>',()=>head+FILES.map(wrap).join('')+'<pre id="out"></pre>'+tail+'</body>'));
  const r=spawnSync(CHROME,['--headless=new','--disable-gpu','--no-sandbox','--virtual-time-budget=10000','--dump-dom','file://'+join(dir,'sheet.html')],{encoding:'utf8',maxBuffer:1<<26});
  const m=/<pre id="out">([\s\S]*?)<\/pre>/.exec(r.stdout||'');
  if(!m){console.error('No output from Chrome\n'+(r.stderr||'').slice(0,2000));process.exit(2)}
  const lines=m[1].replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').split('\n').filter(Boolean);
  lines.filter(l=>!l.startsWith('PASS')).forEach(l=>console.log(l));
  const pass=lines.filter(l=>l.startsWith('PASS')).length,bad=lines.length-pass;
  console.log(`${pass} passed, ${bad} failed`);process.exitCode=bad||!pass?1:0;
}finally{rmSync(dir,{recursive:true,force:true})}

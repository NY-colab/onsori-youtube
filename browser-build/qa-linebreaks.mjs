// Shows every caption of a reviewed JSON over the real YouTube player and counts the rendered
// lines of each row, so any automatic wrap (beyond the "\n" breaks in the text) is reported.
// Usage: ONSORI_CHROMIUM_PATH=... node browser-build/qa-linebreaks.mjs <videoId> <json> <out-dir> <width>x<height>
import {chromium} from 'playwright';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const [VID,file,out,size]=process.argv.slice(2);const [W,H]=size.split('x').map(Number);const golden=JSON.parse(readFileSync(file,'utf8'));
const ext=fileURLToPath(new URL('../extension',import.meta.url));
const ctx=await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(),'onsori-lines-')),{headless:false,executablePath:process.env.ONSORI_CHROMIUM_PATH||undefined,viewport:{width:W,height:H},args:['--headless=new',`--disable-extensions-except=${ext}`,`--load-extension=${ext}`,'--mute-audio','--autoplay-policy=no-user-gesture-required']});
const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');const id=new URL(sw.url()).host;
const extPage=await ctx.newPage();await extPage.goto(`chrome-extension://${id}/help.html`);
await extPage.evaluate(([key,doc])=>chrome.storage.local.set({localConsent:{enabled:true,version:2,enabledAt:Date.now()},settings:{autoAnalyze:false,enabled:true},[key]:{ready:true,displayVersion:2,origin:'import',document:doc,savedAt:Date.now()}}),[`cc:${VID}`,golden]);
const page=await ctx.newPage();
await page.goto(`https://www.youtube.com/watch?v=${VID}`,{waitUntil:'domcontentloaded'});
await page.waitForFunction(()=>{const v=document.querySelector('video');return v&&Number.isFinite(v.duration)&&v.duration>5&&!document.querySelector('.ad-showing');},null,{timeout:120000});
await page.bringToFront();await page.evaluate(()=>{const v=document.querySelector('video');v.muted=true;v.pause();});
const seek=t=>page.evaluate(async time=>{const v=document.querySelector('video');for(let k=0;k<3;k++){if(document.querySelector('.ad-showing'))await new Promise(r=>setTimeout(r,1500));v.pause();await new Promise(r=>{const d=()=>{v.removeEventListener('seeked',d);r();};v.addEventListener('seeked',d);setTimeout(r,3000);v.currentTime=time;});await new Promise(r=>setTimeout(r,250));if(Math.abs(v.currentTime-time)<.3)return true;}return false;},t);
const measure=()=>page.evaluate(()=>{const host=document.querySelector('onsori-captions');const box=host.shadowRoot.querySelector('.captions'),pic=document.querySelector('video').getBoundingClientRect();
  return {player:Math.round(pic.width),rows:[...box.querySelectorAll('.cue')].map(r=>{const span=r.querySelector('.line > span:last-child');const range=document.createRange();range.selectNodeContents(span);const tops=new Set([...range.getClientRects()].filter(q=>q.width>1).map(q=>Math.round(q.top)));
    const rb=r.getBoundingClientRect();return {kind:[...r.classList].find(c=>c!=='cue'),text:span.textContent,lines:tops.size,size:parseFloat(getComputedStyle(r.querySelector('.line')).fontSize),inside:rb.left>=pic.left-1&&rb.right<=pic.right+1&&rb.bottom<=pic.bottom+1,geo:[Math.round(rb.left),Math.round(rb.right),Math.round(rb.bottom),Math.round(pic.left),Math.round(pic.right),Math.round(pic.bottom),Math.round(scrollY)]};})};});
const report=[];let player=0;
for(const c of golden.cues.filter(c=>c.kind!=='music')){
  const t=c.start+Math.min(.4,(c.end-c.start)/2);if(!(await seek(t))){report.push({id:c.id,seekFailed:true});continue;}
  const m=await measure();player=m.player;const row=m.rows.find(r=>r.text.endsWith(c.kind==='speech'?c.text:c.text.slice(0,4))||r.text.includes(c.text));
  const expected=c.kind==='speech'?c.text.split('\n').length:1;
  report.push({id:c.id,kind:c.kind,text:c.text.replace('\n',' / '),expected,lines:row?.lines??null,size:row?.size??null,inside:row?.inside??null,geo:row?.inside===false?row.geo:undefined,found:Boolean(row),rows:m.rows.length});
}
const bad=report.filter(r=>r.seekFailed||!r.found||r.lines!==r.expected||r.inside===false);
writeFileSync(join(out,`lines-${VID}-${size}.json`),JSON.stringify(report,null,1));
await seek(golden.cues.find(c=>c.kind==='speech'&&c.text.includes('\n')&&golden.cues.some(s=>s.kind==='sound'&&s.start<=c.start+.5&&s.end>c.start+.5))?.start+.5||30);
await page.screenshot({path:join(out,`lines-${VID}-${size}.png`)});
console.log(JSON.stringify({size,player,checked:report.length,problems:bad.length,maxSize:Math.max(...report.map(r=>r.size||0)),bad:bad.slice(0,15)},null,1));
await ctx.close();



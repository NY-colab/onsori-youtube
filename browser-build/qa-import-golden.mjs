// Demo-laptop procedure check for a reviewed caption JSON on the real YouTube page:
// auto analysis off -> open video -> "JSON 가져오기" -> sample what is shown -> auto analysis back on,
// reload, wait, and confirm the reviewed captions were not replaced.
// Usage: ONSORI_CHROMIUM_PATH=... node browser-build/qa-import-golden.mjs <videoId> <json> <out-dir>
import {chromium} from 'playwright';
import {mkdtempSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const [VID,file,out]=process.argv.slice(2);const golden=JSON.parse(readFileSync(file,'utf8'));
const ext=fileURLToPath(new URL('../extension',import.meta.url));
const ctx=await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(),'onsori-import-')),{headless:false,executablePath:process.env.ONSORI_CHROMIUM_PATH||undefined,viewport:{width:1500,height:950},args:['--headless=new',`--disable-extensions-except=${ext}`,`--load-extension=${ext}`,'--mute-audio','--autoplay-policy=no-user-gesture-required']});
const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');const id=new URL(sw.url()).host;
const extPage=await ctx.newPage();await extPage.goto(`chrome-extension://${id}/help.html`);
const store=v=>extPage.evaluate(x=>chrome.storage.local.set(x),v),get=k=>extPage.evaluate(k=>chrome.storage.local.get(k).then(r=>r[k]),k);
await store({localConsent:{enabled:true,version:2,enabledAt:Date.now()},cloudConsent:{choice:'granted',version:2,at:Date.now()},settings:{autoAnalyze:false,enabled:true}});
const page=await ctx.newPage();
const ready=async()=>{await page.waitForFunction(()=>{const v=document.querySelector('video');return v&&Number.isFinite(v.duration)&&v.duration>5&&!document.querySelector('.ad-showing');},null,{timeout:120000});await page.bringToFront();};
await page.goto(`https://www.youtube.com/watch?v=${VID}`,{waitUntil:'domcontentloaded'});await ready();
await page.locator('#importFile').waitFor({state:'attached',timeout:30000});await page.waitForTimeout(1500);
await page.locator('#importFile').setInputFiles(file);await page.waitForTimeout(2500);
const feedback=await page.locator('#feedback').textContent().catch(()=>null);
const seek=t=>page.evaluate(time=>new Promise(r=>{const v=document.querySelector('video');v.pause();if(Math.abs(v.currentTime-time)<.01){setTimeout(r,400);return;}const d=()=>{v.removeEventListener('seeked',d);setTimeout(r,500);};v.addEventListener('seeked',d);setTimeout(()=>{v.removeEventListener('seeked',d);r();},4000);v.currentTime=time;}),t);
const rows=()=>page.evaluate(()=>[...(document.querySelector('onsori-captions')?.shadowRoot.querySelectorAll('.cue')||[])].map(r=>({kind:[...r.classList].find(c=>c!=='cue'),text:r.textContent,size:parseFloat(getComputedStyle(r.querySelector('.line')).fontSize)})));
async function sample(){const speech=golden.cues.filter(c=>c.kind==='speech');const step=Math.max(1,Math.floor(speech.length/12));const checks=[];
  for(let i=0;i<speech.length;i+=step){const c=speech[i],t=(c.start+c.end)/2;await seek(t);const rs=await rows(),row=rs.find(r=>r.kind==='speech');checks.push({t:+t.toFixed(1),ok:Boolean(row&&row.text.endsWith(c.text)),shown:row?.text??null,size:row?.size??null,music:rs.find(r=>r.kind==='music')?.text??null});}
  return checks;}
const first=await sample();await page.screenshot({path:join(out,`import-${VID}.png`)});
// Back to the laptop default: auto analysis on, reload, give it time to (not) start.
await store({settings:{autoAnalyze:true,enabled:true}});await page.reload({waitUntil:'domcontentloaded'});await ready();
await page.evaluate(()=>{const v=document.querySelector('video');v.muted=true;v.play();});await page.waitForTimeout(30000);
const entry=await get(`cc:${VID}`),op=await get('operation')||{};
const second=await sample();
const bad=a=>a.filter(c=>!c.ok);
console.log(JSON.stringify({feedback,firstMismatches:bad(first),checked:first.length,sizes:[...new Set(first.map(c=>c.size))].sort(),music:[...new Set(first.map(c=>c.music).filter(Boolean))],afterAuto:{origin:entry?.origin,reviewed:entry?.document?.metadata?.reviewed,cues:entry?.document?.cues?.length,phase:op.phase??'idle',opVideo:op.videoId??null,mismatches:bad(second)},sample:first.slice(0,4)},null,1));
await ctx.close();

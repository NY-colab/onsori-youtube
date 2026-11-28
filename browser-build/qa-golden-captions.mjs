// Runs full analysis on one YouTube video with the unpacked extension (cloud consent granted),
// saves the caption document, then captures the bottom subtitle band of the original video at
// every dialogue cue so a person can check each line against the burned-in subtitles.
// Usage: ONSORI_CHROMIUM_PATH=... node browser-build/qa-golden-captions.mjs <videoId> <out-dir>
import {chromium} from 'playwright';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const [VID,out]=process.argv.slice(2);mkdirSync(join(out,'frames'),{recursive:true});
const ext=fileURLToPath(new URL('../extension',import.meta.url));
const ctx=await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(),'onsori-golden-')),{headless:false,executablePath:process.env.ONSORI_CHROMIUM_PATH||undefined,viewport:{width:1600,height:1000},args:['--headless=new',`--disable-extensions-except=${ext}`,`--load-extension=${ext}`,'--mute-audio','--autoplay-policy=no-user-gesture-required']});
const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');const id=new URL(sw.url()).host;
const extPage=await ctx.newPage();await extPage.goto(`chrome-extension://${id}/help.html`);
await extPage.evaluate(()=>chrome.storage.local.set({localConsent:{enabled:true,version:2,enabledAt:Date.now()},cloudConsent:{choice:'granted',version:2,at:Date.now()},settings:{autoAnalyze:true,enabled:true}}));
const page=await ctx.newPage();
const log=[];page.on('console',m=>{if(/onsori|온소리/i.test(m.text()))log.push(m.text());});
await page.goto(`https://www.youtube.com/watch?v=${VID}`,{waitUntil:'domcontentloaded'});
await page.waitForFunction(()=>{const v=document.querySelector('video');return v&&Number.isFinite(v.duration)&&v.duration>5&&!document.querySelector('.ad-showing');},null,{timeout:120000});
await page.bringToFront();
const started=Date.now();let op={};
for(;;){
  await page.waitForTimeout(3000);
  op=await extPage.evaluate(()=>chrome.storage.local.get('operation').then(r=>r.operation||{}));
  if(op.videoId===VID&&['done','error','cancelled'].includes(op.phase))break;
  if(Date.now()-started>15*60*1000)throw new Error('analysis timeout '+JSON.stringify(op).slice(0,300));
  // Automatic start can be skipped while an ad plays; ask again through the panel button.
  if(Date.now()-started>40000&&(!op.videoId||op.videoId!==VID||op.phase==='idle')){const b=page.locator('#capture');if(await b.isVisible().catch(()=>false)&&await b.isEnabled().catch(()=>false))await b.click().catch(()=>{});}
}
const entry=await extPage.evaluate(key=>chrome.storage.local.get(key).then(r=>r[key]),`cc:${VID}`);
writeFileSync(join(out,`${VID}.analysis.json`),JSON.stringify({operation:op,entry},null,2));
const doc=entry?.document;console.log(JSON.stringify({phase:op.phase,message:op.message,cues:doc?.cues?.length,duration:doc?.duration,meta:doc?.metadata?.screen_subtitles,seconds:Math.round((Date.now()-started)/1000)}));
if(process.env.NO_FRAMES){await ctx.close();process.exit(0);}
// Frames: hide the extension overlay and capture the picture at each dialogue cue's middle.
await page.addStyleTag({content:'onsori-captions{display:none!important}.ytp-chrome-bottom,.ytp-gradient-bottom,.ytp-ce-element,.ytp-paid-content-overlay{opacity:0!important}'});
const speech=(doc?.cues||[]).filter(c=>c.kind==='speech');
for(const c of speech){
  const t=(c.start+c.end)/2;
  await page.evaluate(time=>new Promise(res=>{const v=document.querySelector('video');v.pause();const done=()=>{v.removeEventListener('seeked',done);setTimeout(res,350);};v.addEventListener('seeked',done);v.currentTime=time;}),t);
  const box=await page.locator('video').boundingBox();
  await page.screenshot({path:join(out,'frames',`${VID}-${c.id}.jpg`),type:'jpeg',quality:80,clip:{x:box.x,y:box.y+box.height*.55,width:box.width,height:box.height*.45}});
}
writeFileSync(join(out,`${VID}.log.txt`),log.join('\n'));
await ctx.close();

// Plays a YouTube video once at normal speed (no extension) and saves the picture every
// 0.5 s with its playback time, for transcribing burned-in subtitles by hand.
// Usage: ONSORI_CHROMIUM_PATH=... node browser-build/qa-capture-frames.mjs <videoId> <out-dir>
import {chromium} from 'playwright';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const [VID,out]=process.argv.slice(2);const dir=join(out,`frames-${VID}`);mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:false,executablePath:process.env.ONSORI_CHROMIUM_PATH||undefined,args:['--headless=new','--mute-audio','--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage({viewport:{width:1600,height:1000}});
await page.goto(`https://www.youtube.com/watch?v=${VID}`,{waitUntil:'domcontentloaded'});
await page.waitForFunction(()=>{const v=document.querySelector('video');return v&&Number.isFinite(v.duration)&&v.duration>5&&!document.querySelector('.ad-showing');},null,{timeout:120000});
await page.addStyleTag({content:'.ytp-chrome-bottom,.ytp-gradient-bottom,.ytp-gradient-top,.ytp-chrome-top,.ytp-ce-element,.ytp-paid-content-overlay,.ytp-caption-window-container,.ytp-pause-overlay,.ytp-spinner{opacity:0!important}'});
const duration=await page.evaluate(()=>{const v=document.querySelector('video');v.muted=true;v.currentTime=0;v.playbackRate=1;v.play();return v.duration;});
const index=[];let last=-1;
while(true){
  const state=await page.evaluate(()=>{const v=document.querySelector('video');return {t:v.currentTime,ended:v.ended,ad:!!document.querySelector('.ad-showing'),paused:v.paused};});
  if(state.ended||state.t>=duration-.2)break;
  if(state.ad||state.paused){await page.evaluate(()=>document.querySelector('video').play()).catch(()=>{});await page.waitForTimeout(300);continue;}
  if(state.t-last>=.45){
    const box=await page.locator('video').boundingBox();const name=`${String(Math.round(state.t*10)).padStart(5,'0')}.jpg`;
    await page.screenshot({path:join(dir,name),type:'jpeg',quality:82,clip:box});index.push({t:+state.t.toFixed(2),file:name});last=state.t;
  }
  await page.waitForTimeout(60);
}
writeFileSync(join(dir,'index.json'),JSON.stringify({video:VID,duration,frames:index},null,1));
console.log(JSON.stringify({video:VID,duration,frames:index.length}));
await browser.close();

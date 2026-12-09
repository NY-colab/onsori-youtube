// QA for the popup layout: render popup.html with a stubbed chrome API in several states and
// report each tab's height against Chrome's 600px popup limit, with screenshots.
// Usage: ONSORI_CHROMIUM_PATH=... node browser-build/qa-popup-layout.mjs <out-dir>
import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const out=process.argv[2]||'.',ext=fileURLToPath(new URL('../extension/',import.meta.url));mkdirSync(out,{recursive:true});
const cue=(i,start,end,text,kind='speech')=>({id:`s${i}`,start,end,text,kind,dbfs:-20,relative_db:0,scale:1,confidence:.9,source:'qa',review_required:false});
const doc={schema_version:'1.0',video_id:'abcdefghijk',title:'QA',duration:300,cues:[cue(1,1,3,'안녕하세요'),cue(2,3,5,'문 닫히는 소리','sound')],warnings:[],metadata:{audio_analyzed:true}};
const states={
  firstUse:{localEnabled:false},
  ready:{localEnabled:true,document:doc,hasStoredDocument:true,correction:{enabled:true,provider:'cloud',ready:true,label:'DeepInfra · DeepSeek V4 Flash'},cloud:{offered:true,consent:'granted'}},
  consent:{localEnabled:true,cloud:{offered:true,consent:null,dailyMinutes:20}},
  running:{localEnabled:true,document:doc,hasStoredDocument:true,operation:{phase:'running',videoId:'abcdefghijk',tabId:7,mode:'full',progress:.4,message:'01:00 / 05:00 구간을 분석하고 있습니다.'}},
};
const browser=await chromium.launch({executablePath:process.env.ONSORI_CHROMIUM_PATH||undefined});
const report={};
for(const scheme of ['dark','light'])for(const [name,state] of Object.entries(states)){
  if(scheme==='light'&&name!=='ready')continue;
  const page=await browser.newPage({viewport:{width:372,height:600},colorScheme:scheme,deviceScaleFactor:2});
  await page.route('http://onsori.test/**',route=>route.fulfill({path:join(ext,new URL(route.request().url()).pathname.slice(1))}));
  await page.addInitScript(([state])=>{
    const base={videoId:'abcdefghijk',tabId:7,title:'[실증데이] 소리로 보는 영상 — 대사·효과음·음악 자막 시연 - YouTube',document:null,hasStoredDocument:false,awaitingAnalysis:false,settings:null,analysisOptions:{language:'ko',capture_frames:false,music_detail:true,read_screen:true},cloud:{offered:false},correction:{enabled:false,provider:'cli',ready:false},operation:{phase:'idle'}};
    window.chrome={runtime:{async sendMessage(m){if(m.type==='GET_STATE'){const core=await import('/core.js');return {ok:true,...base,...state,settings:core.DEFAULT_SETTINGS};}return {ok:true};}},storage:{local:{async get(){return {};},async remove(){}},onChanged:{addListener(){}}}};
  },[state]);
  await page.goto('http://onsori.test/popup.html');await page.waitForTimeout(700);
  const tabs=await page.$$('[role=tab]');report[`${scheme}:${name}`]={};
  for(const [i,tab] of tabs.entries()){
    await tab.click();await page.waitForTimeout(250);
    const h=await page.evaluate(()=>({scroll:document.body.scrollHeight,overflow:document.body.scrollHeight>600}));
    report[`${scheme}:${name}`][await tab.textContent()]=h;
    if(name==='ready'||i===0)await page.screenshot({path:join(out,`${scheme}-${name}-${i}.png`),fullPage:true});
  }
  await page.close();
}
// Fine-tune details open in the design tab.
const page=await browser.newPage({viewport:{width:372,height:600},colorScheme:'dark',deviceScaleFactor:2});
await page.route('http://onsori.test/**',route=>route.fulfill({path:join(ext,new URL(route.request().url()).pathname.slice(1))}));
await page.addInitScript(()=>{window.chrome={runtime:{async sendMessage(m){if(m.type==='GET_STATE'){const core=await import('/core.js');return {ok:true,videoId:'v',tabId:1,title:'영상 - YouTube',document:null,settings:core.DEFAULT_SETTINGS,analysisOptions:{language:'ko'},localEnabled:true,cloud:{},correction:{},operation:{phase:'idle'}};}return {ok:true};}},storage:{local:{async get(){return {};}},onChanged:{addListener(){}}}};});
await page.goto('http://onsori.test/popup.html');await page.waitForTimeout(600);await page.click('#tab-design');await page.click('.fine-tune summary');await page.waitForTimeout(200);
report['dark:design-open']=await page.evaluate(()=>document.body.scrollHeight);await page.screenshot({path:join(out,'dark-design-open.png'),fullPage:true});
console.log(JSON.stringify(report,null,1));await browser.close();

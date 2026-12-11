import {STYLE_DEFAULTS,normalizeCaptionStyle} from './caption-style.js';
// typographyVersion 3 (2026-11-29): the default size change moved from "보통" (1) to "약하게" (.5).
export const DEFAULT_SETTINGS = Object.freeze({typographyVersion:3,autoAnalyze:true,enabled:true,editMode:false,showSpeech:true,showSound:true,showMusic:true,infoLevel:'standard',effectStrength:.5,baseSize:14,offset:0,positionX:50,positionY:88,hideScreenSpeech:true,soundPositionX:null,soundPositionY:null,...STYLE_DEFAULTS});
export const KIND_NAMES = Object.freeze({speech:'대사',sound:'효과음',music:'음악'});
export function normalizeSettings(value={}) {
  const s={...DEFAULT_SETTINGS,...normalizeCaptionStyle(value)};
  for(const key of ['autoAnalyze','enabled','editMode','showSpeech','showSound','showMusic','hideScreenSpeech']) if(typeof value[key]==='boolean') s[key]=value[key];
  // Music and effect rows sit above the dialogue until dragged away; then they keep their own place.
  if(value.soundPositionX!=null&&value.soundPositionY!=null&&value.soundPositionX!==''&&value.soundPositionY!==''&&Number.isFinite(Number(value.soundPositionX))&&Number.isFinite(Number(value.soundPositionY))){s.soundPositionX=Math.min(100,Math.max(0,Number(value.soundPositionX)));s.soundPositionY=Math.min(100,Math.max(0,Number(value.soundPositionY)));}
  if(['simple','standard','rich'].includes(value.infoLevel)) s.infoLevel=value.infoLevel;
  const version=Number(value.typographyVersion)||0;
  if([0,.5,1,1.5,2].includes(Number(value.effectStrength))) s.effectStrength=Number(value.effectStrength);
  // Preferences saved before version 3 hold the old default "보통" (1) for anyone who opened the
  // panel; move that value to the new default once. Other strengths were chosen and are kept.
  if(version<3&&s.effectStrength===1) s.effectStrength=DEFAULT_SETTINGS.effectStrength;
  // Migrate stored pre-v2 preferences exactly once, including custom sizes.
  if(value.baseSize!=null&&Number.isFinite(Number(value.baseSize))) s.baseSize=Math.min(28,Math.max(8,Number(value.baseSize)*(version>=2?1:.5)));
  if(Number.isFinite(Number(value.offset))) s.offset=Math.min(30,Math.max(-30,Number(value.offset)));
  for(const key of ['positionX','positionY']) if(value[key]!=null&&Number.isFinite(Number(value[key]))) s[key]=Math.min(100,Math.max(0,Number(value[key])));
  return s;
}
// One-click starting points (field validation 2026-11-29: too many settings before watching).
// Each sets only what it names; the look, size and position stay as chosen.
export const SETTING_PRESETS=Object.freeze({
  speech:Object.freeze({label:'대사 중심',showSpeech:true,showSound:true,showMusic:false,infoLevel:'simple',effectStrength:0}),
  sound:Object.freeze({label:'소리 포함',showSpeech:true,showSound:true,showMusic:true,infoLevel:'standard',effectStrength:.5}),
  screen:Object.freeze({label:'화면에 자막 있는 영상',showSpeech:false,showSound:true,showMusic:true,infoLevel:'standard',effectStrength:0})
});
export function presetSettings(settings,id){const preset=SETTING_PRESETS[id];if(!preset)throw new Error('알 수 없는 추천 설정입니다.');const {label,...values}=preset;return normalizeSettings({...settings,...values,typographyVersion:DEFAULT_SETTINGS.typographyVersion});}
// Back to the defaults for everything shown on the video; analysis and editing switches stay.
export function resetDisplaySettings(settings){return normalizeSettings({...DEFAULT_SETTINGS,autoAnalyze:settings.autoAnalyze,enabled:settings.enabled,editMode:settings.editMode});}
function fail(message){throw new Error(message);}
function number(value,label,min,max){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max) fail(`${label} 값이 올바르지 않습니다.`);return value;}
function string(value,label,max=5000){if(typeof value!=='string'||value.length>max) fail(`${label}은 ${max}자 이내의 문자열이어야 합니다.`);return value.replace(/\u0000/g,'');}
function nullableNumber(value,label,min,max){return value==null?null:number(value,label,min,max);}
export function validateDocument(input){
  if(!input||typeof input!=='object'||Array.isArray(input)) fail('자막 JSON 객체를 선택해 주세요.');
  if(input.schema_version!=='1.0') fail('지원하는 자막 형식은 schema_version 1.0입니다.');
  const duration=number(input.duration,'영상 길이',Number.MIN_VALUE,86400);
  const video_id=input.video_id==null?null:string(input.video_id,'영상 ID',11);
  if(video_id!==null&&!/^[A-Za-z0-9_-]{11}$/.test(video_id))fail('YouTube 영상 ID는 영문, 숫자, _ 또는 -로 구성된 11자리여야 합니다.');
  if(!Array.isArray(input.cues)||input.cues.length>10000) fail('자막은 10,000개 이하여야 합니다.');
  const ids=new Set();
  const cues=input.cues.map((c,i)=>{
    if(!c||typeof c!=='object'||Array.isArray(c)) fail(`${i+1}번 자막 형식이 올바르지 않습니다.`);
    const id=string(c.id,`${i+1}번 ID`,100);if(!id||ids.has(id)) fail('자막 ID가 비어 있거나 중복됩니다.');ids.add(id);
    const start=number(c.start,`${i+1}번 시작 시간`,0,86400),end=number(c.end,`${i+1}번 종료 시간`,0,86400);
    if(end<=start||end>duration+.05) fail(`${i+1}번 자막의 시간 범위가 영상 길이와 맞지 않습니다.`);
    if(!Object.hasOwn(KIND_NAMES,c.kind)) fail(`${i+1}번 자막 유형이 올바르지 않습니다.`);
    const text=string(c.text,`${i+1}번 자막`,2000);if(!text.length)fail(`${i+1}번 자막 내용을 입력해 주세요.`);
    const cue={id,start,end,text,kind:c.kind,dbfs:nullableNumber(c.dbfs,'음량',-120,12),relative_db:nullableNumber(c.relative_db,'상대 음량',-120,120),scale:number(c.scale??1,'크기 배율',.75,1.55),confidence:nullableNumber(c.confidence,'신뢰도',0,1),source:string(c.source??'import','분석 출처',200),review_required:typeof c.review_required==='boolean'?c.review_required:true};
    if(Object.hasOwn(c,'volume_profile')){
      if(!Array.isArray(c.volume_profile)||c.volume_profile.length>12002)fail('시간별 음량 정보는 12,002개 이하여야 합니다.');
      let previous=-Infinity;
      cue.volume_profile=c.volume_profile.map(point=>{
        if(!point||typeof point!=='object'||Array.isArray(point))fail('시간별 음량 정보 형식이 올바르지 않습니다.');
        const time=number(point.time,'음량 시각',Math.max(0,start-.05),Math.min(86400,end+.05));
        if(time<=previous)fail('음량 시각은 중복 없이 증가해야 합니다.');previous=time;
        return {time,scale:number(point.scale,'시간별 크기 배율',.75,1.55),dbfs:number(point.dbfs,'시간별 음량',-120,12)};
      });
    }
    if(c.details!=null) cue.details=string(c.details,'상세 설명',4000);
    if(c.analysis_note!=null) cue.analysis_note=string(c.analysis_note,'분석 메모',1000);
    if(c.sound_hold!=null){const o=number(c.sound_hold?.original_end,'소리 끝 전 종료 시간',start,end);if(o<end)cue.sound_hold={original_end:o};}
    // Up to 0.4.6 the browser engine stored how a cue was made (model name, timing estimate) as
    // details, which the 'rich' level showed on screen. Such notes now stay in the record only.
    if(cue.details&&isAnalysisNote(cue.details)){cue.analysis_note??=cue.details;delete cue.details;}
    if(c.speaker!=null&&c.kind==='speech') cue.speaker=string(c.speaker,'발화자',40);
    if(c.speech_correction!=null){
      const r=c.speech_correction;
      if(!r||typeof r!=='object'||!['youtube-human-caption','youtube-native-caption','youtube-screen-ocr'].includes(r.reference_source)||r.reference_video_id!==video_id)fail('대사 교정 출처가 올바르지 않습니다.');
      const reference_start=number(r.reference_start,'참조 시작',0,86400),reference_end=number(r.reference_end,'참조 종료',0,86400);
      if(reference_end<=reference_start||!Array.isArray(r.original_words)||r.original_words.length>1000)fail('대사 교정 기록이 올바르지 않습니다.');
      cue.speech_correction={original_text:string(r.original_text,'교정 전 대사',2000),original_source:string(r.original_source,'교정 전 출처',200),corrected_text:string(r.corrected_text,'교정 대사',2000),reference_source:r.reference_source,reference_video_id:video_id,reference_start,reference_end,similarity:number(r.similarity,'대사 일치도',0,1),word_timing_status:'cleared_after_source_correction',original_words:r.original_words.map(w=>{const start=number(w.start,'원본 단어 시작',0,86400),end=number(w.end,'원본 단어 종료',0,86400);if(end<=start)fail('원본 단어 시각이 올바르지 않습니다.');return {start,end,text:string(w.text,'원본 단어',500)};})};
    }
    if(c.ai_correction!=null){
      const r=c.ai_correction;
      if(!r||typeof r!=='object'||Array.isArray(r)||typeof r.model!=='string'||!/^[A-Za-z0-9._\/-]{1,100}$/.test(r.model))fail('AI 보정 기록이 올바르지 않습니다.');
      cue.ai_correction={original_text:string(r.original_text,'보정 전 대사',2000),model:r.model};
    }
    if(c.user_edit!=null){
      if(!c.user_edit||typeof c.user_edit!=='object'||Array.isArray(c.user_edit))fail('직접 고친 자막 기록이 올바르지 않습니다.');
      cue.user_edit={original_text:string(c.user_edit.original_text,'고치기 전 자막',2000)};
    }
    if(c.words!=null){if(!Array.isArray(c.words)||c.words.length>1000) fail('단어 정보가 너무 많습니다.');cue.words=c.words.map(w=>{const ws=number(w.start,'단어 시작',Math.max(0,start-.05),Math.min(86400,end+.05)),we=number(w.end,'단어 종료',Math.max(0,start-.05),Math.min(86400,end+.05));if(we<=ws)fail('단어 시간 범위가 올바르지 않습니다.');return {start:ws,end:we,text:string(w.text,'단어',500)};});}
    return cue;
  }).sort((a,b)=>a.start-b.start||a.end-b.end);
  const warnings=Array.isArray(input.warnings)?input.warnings.slice(0,100).map(w=>string(w,'알림',2000)):[];
  // Copy only plain JSON metadata and impose a bounded serialized size.
  let metadata={};if(input.metadata&&typeof input.metadata==='object'&&!Array.isArray(input.metadata)){const raw=JSON.stringify(input.metadata);if(raw.length>200000)fail('메타데이터가 너무 큽니다.');metadata=JSON.parse(raw);}
  return {schema_version:'1.0',video_id,title:string(input.title??'제목 없는 자막','제목',300),duration,cues,warnings,metadata};
}
export function parseDocument(text){if(typeof text!=='string'||text.length>10*1024*1024)fail('자막 JSON은 10MB 이하만 가져올 수 있습니다.');let value;try{value=JSON.parse(text);}catch{fail('JSON 파일을 읽을 수 없습니다. 파일 내용을 확인해 주세요.');}return validateDocument(value);}
export function youtubeId(value){try{const u=new URL(value);if(!['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname)||!['http:','https:'].includes(u.protocol))return null;const id=u.hostname==='youtu.be'?u.pathname.slice(1).split('/')[0]:u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(shorts|embed|live)\/([^/]+)/)?.[2];return /^[\w-]{11}$/.test(id||'')?id:null;}catch{return null;}}
// Fixed stacking (field validation 2026-11-29): music on top, effects below it, dialogue at the
// bottom, whatever started first, so a line never jumps above or below the dialogue mid-scene.
export const STACK_ORDER=Object.freeze({music:0,sound:1,speech:2});
// Dialogue read from subtitles burned into the picture (source "screen-ocr") is already on screen;
// showing it again doubles the reading (field validation 2026-11-29). Such lines are hidden unless
// the viewer turns hideScreenSpeech off. Lines filled in from YouTube captions are not on screen and stay.
export const onScreenSpeech=cue=>cue.kind==='speech'&&cue.source==='screen-ocr';
export function activeCues(doc,time,settings=DEFAULT_SETTINGS){if(!doc||!settings.enabled||!Number.isFinite(time))return [];const at=time-Number(settings.offset||0);return doc.cues.filter(c=>c.start<=at&&c.end>at&&settings[{speech:'showSpeech',sound:'showSound',music:'showMusic'}[c.kind]]&&!(settings.hideScreenSpeech!==false&&onScreenSpeech(c))).sort((a,b)=>STACK_ORDER[a.kind]-STACK_ORDER[b.kind]||a.start-b.start||a.end-b.end);}
function volumePointAt(profile,time){
  if(time<=profile[0].time)return {...profile[0],time};
  if(time>=profile.at(-1).time)return {...profile.at(-1),time};
  let low=0,high=profile.length-1;
  while(high-low>1){const mid=(low+high)>>1;if(profile[mid].time<=time)low=mid;else high=mid;}
  const a=profile[low],b=profile[high],ratio=(time-a.time)/(b.time-a.time);
  return {time,scale:a.scale+(b.scale-a.scale)*ratio,dbfs:a.dbfs+(b.dbfs-a.dbfs)*ratio};
}
// Timing edits keep the measured curve within the newly selected interval.
export function trimVolumeProfile(profile,start,end){
  if(!profile?.length)return undefined;
  const points=profile.filter(p=>p.time>start&&p.time<end);
  // At most two new edge points; retain the validated document size bound.
  if(points.length>12000)points.splice(12000);
  return [volumePointAt(profile,start),...points,volumePointAt(profile,end)];
}
// Loudness-to-size mapping. Edited videos keep dialogue within a few dB, so the
// stored analyzer scale (whole-line RMS against the whole-video median, 1 dB = 2.5%)
// changes most lines by about 1px. Sizes are therefore derived at display time:
// each cue's loud part (75th percentile of its 100 ms levels) is compared with the
// video's typical dialogue line. Louder lines grow by LOUDNESS_UP per dB.
// Field validation 2026-11-29: lines never shrink below the chosen size (a sudden drop forced
// viewers to strain), and only dialogue changes size, so a loud effect or song never outgrows
// the dialogue it accompanies.
export const LOUDNESS_UP=1/12,LOUDNESS_MIN=1,LOUDNESS_MAX=1.6;
const loudnessCache=new WeakMap(),contextCache=new WeakMap();
// Relative dB (against the analyzer's whole-video reference) of the cue's loud part.
export function cueLoudness(cue){
  if(!cue||typeof cue!=='object')return null;
  if(loudnessCache.has(cue))return loudnessCache.get(cue);
  let value=Number.isFinite(cue.relative_db)?cue.relative_db:null;
  const reference=Number.isFinite(cue.dbfs)&&Number.isFinite(cue.relative_db)?cue.dbfs-cue.relative_db:null;
  const levels=reference===null?[]:(cue.volume_profile||[]).slice(0,-1).map(p=>p.dbfs).filter(v=>Number.isFinite(v)&&v>-60).sort((a,b)=>a-b);
  if(levels.length>=3)value=levels[Math.floor((levels.length-1)*.75)]-reference;
  loudnessCache.set(cue,value);return value;
}
// The video's typical dialogue loudness (median over speech cues), so ordinary lines
// stay at the chosen size and only louder ones grow.
export function loudnessContext(doc){
  const cues=doc?.cues;if(!Array.isArray(cues))return null;
  const cached=contextCache.get(cues);if(cached&&cached.count===cues.length)return cached;
  const pick=list=>list.map(cueLoudness).filter(Number.isFinite).sort((a,b)=>a-b);
  let values=pick(cues.filter(c=>c.kind==='speech'));if(values.length<3)values=pick(cues);
  const m=values.length>>1,center=!values.length?0:values.length%2?values[m]:(values[m-1]+values[m])/2;
  const context={count:cues.length,center};contextCache.set(cues,context);return context;
}
export function captionSize(cue,settings=DEFAULT_SETTINGS,time,context=null){
  // One size per cue for its whole interval; sizes do not pulse during a line.
  if(cue?.kind!=='speech')return settings.baseSize;
  const loud=context?cueLoudness(cue):null;
  const scale=Math.min(LOUDNESS_MAX,Math.max(LOUDNESS_MIN,Number.isFinite(loud)?1+(loud-context.center)*LOUDNESS_UP:(cue.scale??1)));
  return Math.round(settings.baseSize*(1+(scale-1)*settings.effectStrength)*10)/10;
}
// Speaker change marks (user-specified 2026-11-17, "/" chosen over "-" the same day): a dialogue line
// spoken by someone other than the previous labelled line starts with "/ ". Speaker names stay internal.
// Lines without a speaker neither get a mark nor reset the comparison.
const turnsCache=new WeakMap();
export function speakerTurns(doc){
  const cues=doc?.cues;if(!Array.isArray(cues))return new Set();
  const cached=turnsCache.get(cues);if(cached&&cached.count===cues.length)return cached.ids;
  const ids=new Set();let last=null;
  for(const c of cues.filter(c=>c.kind==='speech').sort((a,b)=>a.start-b.start||a.end-b.end)){
    if(typeof c.speaker!=='string'||!c.speaker)continue;
    if(last!==null&&c.speaker!==last)ids.add(c.id);
    last=c.speaker;
  }
  turnsCache.set(cues,{count:cues.length,ids});return ids;
}
export const SPEAKER_MARK='/ ';
export const speakerMark=(doc,cue)=>cue.kind==='speech'&&speakerTurns(doc).has(cue.id)?SPEAKER_MARK:'';
// Captions of one video are stored under their own key, so a save never rewrites other videos.
export const captionKey=videoId=>`cc:${videoId}`;
// Captions the viewer corrected by hand live under their own key (ed:<videoId>), apart from the
// analysis result, so re-analysis or new chunks never overwrite them. Each edit remembers the cue's
// original text and time; it applies to the cue with the same id, or, after re-analysis renamed the
// cues, to the cue of the same kind with the same original text starting within two seconds.
export const editKey=videoId=>`ed:${videoId}`;
export const MAX_EDITS=2000,MAX_EDIT_TEXT=500;
function editMatches(edit,cue){return edit.kind===cue.kind&&((edit.id===cue.id&&Math.abs(edit.start-cue.start)<=.05)||(edit.orig===(cue.user_edit?.original_text??cue.text)&&Math.abs(edit.start-cue.start)<=2));}
const editList=(store,videoId)=>store&&store.video_id===videoId&&Array.isArray(store.edits)?store.edits:[];
export function applyEdits(doc,store){
  const edits=editList(store,doc?.video_id);if(!doc||!edits.length)return doc;
  const used=new Set(),cues=[];let changed=0;
  for(const cue of doc.cues){
    const edit=edits.find(e=>!used.has(e)&&editMatches(e,cue));if(!edit){cues.push(cue);continue;}
    used.add(edit);changed++;if(edit.deleted)continue;
    const {words,...rest}=cue;cues.push({...rest,text:edit.text,user_edit:{original_text:edit.orig},review_required:false});
  }
  return changed?{...doc,cues}:doc;
}
export const editCount=(store,videoId)=>editList(store,videoId).length;
// change: {text} to replace, {deleted:true} to hide, {restore:true} to go back to the analysis text.
export function upsertEdit(store,videoId,cue,change={}){
  const orig=cue.user_edit?.original_text??cue.text,base={id:cue.id,kind:cue.kind,start:cue.start,end:cue.end,orig};
  const edits=editList(store,videoId).filter(e=>!editMatches(e,{...cue,user_edit:{original_text:orig}}));
  const text=String(change.text??'').replace(/[\r\n\t]+/g,' ').replace(/\s{2,}/g,' ').trim().slice(0,MAX_EDIT_TEXT);
  if(!change.restore){
    if(change.deleted||!text)edits.push({...base,deleted:true,updatedAt:Date.now()});
    else if(text!==orig)edits.push({...base,text,updatedAt:Date.now()});
  }
  if(edits.length>MAX_EDITS)fail(`직접 고친 자막은 영상마다 ${MAX_EDITS}개까지 저장합니다.`);
  return {video_id:videoId,edits};
}
// Hand edits are shown without waiting for re-analysis; the cue closest before time when none is on screen.
export function editableCues(doc,time,settings=DEFAULT_SETTINGS){
  const visible=activeCues(doc,time,settings);if(visible.length||!doc)return visible;
  const shown=doc.cues.filter(c=>settings[{speech:'showSpeech',sound:'showSound',music:'showMusic'}[c.kind]]);
  const at=time-Number(settings.offset||0),before=shown.filter(c=>c.start<=at).pop();return before?[before]:shown.slice(0,1);
}
export function readyDocument(entry,operation={},videoId){
  if(!entry?.ready||entry.displayVersion!==2||entry.document?.video_id!==videoId)return null;
  const meta=entry.document.metadata||{};
  // Streaming whole-video analysis publishes every finished minute; those captions stay
  // visible while later minutes are analyzed, after a reload and after an interruption.
  const progressive=entry.origin==='analysis'&&meta.progressive===true&&meta.audio_analyzed===true;
  if(!progressive&&operation.videoId===videoId&&['requesting','preparing','capturing','uploading','queued','running'].includes(operation.phase))return null;
  if(entry.origin!=='import'&&!progressive&&(meta.partial===true||meta.audio_analyzed===false))return null;
  return entry.document;
}
// Sound notation (user-specified 가치봄 rule, 2026-11-05): effects ♪…♪, background music ♬…♬.
// Idempotent, so stored text, older "[…]" / "♪ …" documents and imports all read the same.
export const SOUND_MARKS=Object.freeze({sound:'♪',music:'♬'});
export function soundNotation(kind,text){
  const mark=SOUND_MARKS[kind];if(!mark)return text;
  const body=String(text??'').trim().replace(/^\[([^\]]*)\]$/,'$1').trim().replace(/^[♪♬]+\s*/,'').replace(/\s*[♪♬]+$/,'').trim();
  return body?`${mark} ${body} ${mark}`:`${mark}${mark}`;
}
// Music continuity (field validation 2026-11-29): each 30 s piece is described on its own, so the
// same song can come back reworded ("경쾌한 음악" → "경쾌한 그런 음악") and read as a new song.
// A music cue that starts within MUSIC_GAP s of the previous music cue's end with a similar
// description is shown as "♬♬": the music goes on. Similar means the same text, or a
// character-bigram Dice >= .5 once words every description shares ("배경 음악", "연주") are
// removed, so "경쾌한 배경 음악" and "잔잔한 배경 음악" stay different. A follow-up made only of
// those shared words ("배경 음악이 이어짐") adds nothing new and also counts as the same music.
// A clearly different description, music after a pause, or a cue the viewer corrected by hand
// (user_edit) is shown in full.
export const MUSIC_GAP=1;
const continuationCache=new WeakMap();
const musicWords=text=>String(text??'').replace(/[♪♬\[\]\s.,·…!?~'"()\-]/g,'');
function bigrams(text){const s=text.replace(/배경|음악[이은을가]?|연주|분위기[의가]?|이어짐|계속|사운드/g,''),set=new Set();for(let i=0;i<s.length-1;i++)set.add(s.slice(i,i+2));if(s.length===1)set.add(s);return set;}
export function similarMusic(a,b){
  const p=musicWords(a),q=musicWords(b);if(!p||!q)return false;if(p===q)return true;
  const x=bigrams(p),y=bigrams(q);if(!y.size)return true;if(!x.size)return false;
  let common=0;for(const g of x)if(y.has(g))common++;return 2*common/(x.size+y.size)>=.5;
}
// Map of each continuing music cue to the first cue of its run (the one described in full).
// Cached per cue list and re-checked against the music cues' times and text, because the
// studio edits cues in place.
export function musicContinuations(doc){
  const cues=doc?.cues;if(!Array.isArray(cues))return new Map();
  const music=cues.filter(c=>c.kind==='music'),key=music.map(c=>`${c.start}|${c.end}|${c.user_edit?1:0}|${c.text}`).join('\n');
  const cached=continuationCache.get(cues);if(cached&&cached.key===key)return cached.heads;
  const heads=new Map();let previous=null;
  for(const cue of music){
    if(previous&&!cue.user_edit&&cue.start-previous.end<=MUSIC_GAP&&similarMusic(previous.text,cue.text))heads.set(cue,heads.get(previous)||previous);
    if(!previous||cue.end>=previous.end)previous=cue;
  }
  continuationCache.set(cues,{key,heads});return heads;
}
// Information levels (field validation 2026-11-29, expert: what each level leaves out must be clear):
// simple   - dialogue, the name of each effect, music only where it starts or changes
//            (rows that only say the music goes on are left out; see hideContinuingMusic)
// standard - adds type labels and a "♬♬" row while the same music goes on
// rich     - adds the longer description (details) and the "검토 필요" mark; notes on how a cue was
//            analysed (analysis_note: model name, timing estimate) are never shown (expert, 2026-11-29:
//            '자세하게' music showed only "Gemini 4 Hydrogen 음악 설명")
// Effects keep their name at every level: "♪ 효과음 ♪" alone told the viewer nothing.
export const hideContinuingMusic=level=>level==='simple';
export function captionText(cue,level='standard',continued=false){
  if(cue.kind==='speech')return cue.text;
  if(cue.kind==='music'&&continued)return soundNotation('music','');
  // Also covers documents cached before the music wording update.
  const legacy=cue.kind==='music'&&/미확인|분석 실패|분석 불가/.test(cue.text);
  const text=legacy?`${cue.relative_db>=8?'크게 들리는 ':cue.relative_db<=-8?'작게 들리는 ':''}배경 음악이 이어짐`:cue.text;
  const base=soundNotation(cue.kind,text);
  // Documents cached by 0.4.6 are shown without passing validateDocument again.
  return level==='rich'&&cue.details&&!legacy&&!isAnalysisNote(cue.details)?`${base} · ${cue.details}`:base;
}
// The notes the browser engine wrote into details up to 0.4.6 (browser-engine-signal.js).
export function isAnalysisNote(text){return /^(Gemini 4 Hydrogen 음악 설명|AI 음향 분류)/.test(String(text||''));}
// Line length (field validation 2026-11-29, expert: long lines are hard to follow). A row wraps at
// about 20 Korean characters (CAPTION_CSS: max-width 23em with the type label, keep-all). Dialogue
// that would still need more than two lines is shown in parts, one after another: cut at a sentence
// end, a comma, a written line break or else a space, near equal shares, each part timed by its share
// of the text. A line too short in time for parts (under MIN_PART_SECONDS each) wraps instead.
export const LINE_UNITS=20,MAX_LINES=2,MIN_PART_SECONDS=1;
// Rough rendered width in Hangul-glyph units: Hangul and CJK 1, space .3, other characters .55.
export function textUnits(text){let n=0;for(const ch of String(text??''))n+=/[ᄀ-ᇿ㄰-㆏가-힣一-鿿]/.test(ch)?1:/\s/.test(ch)?.3:.55;return n;}
export function splitLongText(text,limit=LINE_UNITS*MAX_LINES){
  const s=String(text??''),total=textUnits(s);if(total<=limit)return [s];
  const count=Math.ceil(total/limit),cuts=[];let units=0;
  for(let i=0;i<s.length;i++){
    units+=textUnits(s[i]);
    if(i>0&&i<s.length-1&&/\s/.test(s[i])){const before=s.slice(0,i).trimEnd().at(-1);cuts.push({i,units,penalty:s[i]==='\n'||/[.?!…。]/.test(before)?0:/[,，、]/.test(before)?2:6});}
  }
  const parts=[];let from=0;
  for(let k=1;k<count;k++){
    const target=total*k/count;let best=null;
    for(const c of cuts)if(c.i>from){const score=Math.abs(c.units-target)+c.penalty;if(!best||score<best.score)best={...c,score};}
    if(!best)break;parts.push(s.slice(from,best.i).trim());from=best.i;
  }
  parts.push(s.slice(from).trim());return parts.filter(Boolean);
}
// The document as shown on the video: long dialogue split into parts. The first part keeps the cue's
// id (so the speaker-change mark stays on it); later parts get "<id>~2", "~3" and part_of. Hand
// correction works on the stored cues, so the overlay uses this only outside correction mode.
const displayCache=new WeakMap();
export function displayDocument(doc){
  const cues=doc?.cues;if(!Array.isArray(cues))return doc;
  const key=cues.map(c=>c.kind==='speech'?`${c.start}|${c.end}|${c.text}`:'').join('\n'),cached=displayCache.get(cues);
  if(cached&&cached.key===key)return cached.doc;
  const out=[];
  for(const c of cues){
    const parts=c.kind==='speech'?splitLongText(c.text):[];
    if(parts.length<2||(c.end-c.start)/parts.length<MIN_PART_SECONDS){out.push(c);continue;}
    const total=parts.reduce((n,p)=>n+textUnits(p),0);let start=c.start;
    parts.forEach((text,i)=>{const end=i===parts.length-1?c.end:Math.round((start+(c.end-c.start)*textUnits(text)/total)*1000)/1000;out.push({...c,id:i?`${c.id}~${i+1}`:c.id,text:text.replace(/\s*\n\s*/g,' '),start,end,part_of:c.id});start=end;});
  }
  const view={...doc,cues:out};displayCache.set(cues,{key,doc:view});return view;
}
export function clockTime(seconds,decimal=false){const t=Math.max(0,Number(seconds)||0),h=Math.floor(t/3600),m=Math.floor(t%3600/60),s=Math.floor(t%60);return `${h?`${h}:`:''}${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}${decimal?'.'+String(Math.floor((t%1)*1000)).padStart(3,'0'):''}`;}
export function subtitleFile(doc,format){const d=validateDocument(doc),turns=speakerTurns(d);if(format==='json')return JSON.stringify(d,null,2);if(!['srt','vtt'].includes(format))fail('지원하지 않는 내보내기 형식입니다.');const stamp=s=>{const ms=Math.round(s*1000),h=Math.floor(ms/3600000),m=Math.floor(ms%3600000/60000),sec=Math.floor(ms%60000/1000);return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}${format==='srt'?',':'.'}${String(ms%1000).padStart(3,'0')}`;};
  // Conventional subtitle players generally show only one event at a time.
  // Flatten overlap boundaries so dialogue and sound descriptions remain together.
  const points=[...new Set(d.cues.flatMap(c=>[Math.round(c.start*1000)/1000,Math.round(c.end*1000)/1000]))].sort((a,b)=>a-b),intervals=[];
  for(let i=0;i<points.length-1;i++){const a=points[i],b=points[i+1],active=d.cues.filter(c=>c.start<b-.0001&&c.end>a+.0001).sort((x,y)=>(x.kind!=='speech')-(y.kind!=='speech')||x.start-y.start||x.id.localeCompare(y.id));if(!active.length||b<=a)continue;const text=active.map(c=>(c.kind==='speech'?(turns.has(c.id)?SPEAKER_MARK:'')+c.text:soundNotation(c.kind,c.text)).replace(/</g,'‹').replace(/>/g,'›').replace(/\r/g,'').replace(/\n\n/g,'\n')).join('\n');const last=intervals.at(-1);if(last&&last.text===text&&Math.abs(last.end-a)<.001)last.end=b;else intervals.push({start:a,end:b,text});}
  return (format==='vtt'?'WEBVTT\n\n':'')+intervals.map((c,i)=>`${i+1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n')+'\n';
}

// Keep simultaneous captions inside the picture using one common scale factor.
// This preserves the relative loud/quiet size ratio while avoiding top clipping.
export function fitCaptionBox(box,maxHeight){
  const rows=[...box.children];if(!rows.length||maxHeight<=0)return 1;
  const sizes=rows.map(row=>parseFloat(getComputedStyle(row).fontSize));let factor=1;
  for(let i=0;i<8&&box.getBoundingClientRect().height>maxHeight+.5;i++){
    factor*=Math.min(.95,Math.sqrt(maxHeight/box.getBoundingClientRect().height)*.95);
    rows.forEach((row,j)=>row.style.setProperty('font-size',`${sizes[j]*factor}px`,'important'));
  }
  return factor;
}

// Reuse caption nodes during playback. Quantization avoids needless layout work;
// every changed fit starts from desired sizes, never from previously shrunk rows.
const captionLayouts=new WeakMap();
export function updateCaptionSizes(box,cues,settings,time,responsiveScale,maxHeight,layoutKey='',context=null){
  const rows=[...box.children],sizes=cues.map(c=>Math.round(captionSize(c,settings,time,context)*responsiveScale*2)/2);
  const key=`${layoutKey}|${maxHeight}|${sizes.join(',')}`,previous=captionLayouts.get(box);
  if(previous?.key===key&&rows.length===previous.rows.length&&rows.every((row,i)=>row===previous.rows[i]))return false;
  rows.forEach((row,i)=>{if(sizes[i]!==undefined){row.style.setProperty('font-size',`${sizes[i]}px`,'important');row.style.setProperty('--cue-size',`${sizes[i]}px`);row.style.setProperty('--font-size',`${sizes[i]}px`);}});
  fitCaptionBox(box,maxHeight);captionLayouts.set(box,{key,rows});return true;
}

// Dragging the captions with the mouse (2026-11-29): the pointer's movement as a share of the
// picture is added to the position where the drag started, kept within 0–100 %. One decimal
// while moving keeps the motion smooth; the stored value is rounded like the panel sliders.
export function dragPosition(from,dx,dy,bounds,round=false){
  const share=(value,size)=>size>0&&Number.isFinite(value)?value/size*100:0;
  const fit=value=>{const v=Math.min(100,Math.max(0,value));return round?Math.round(v):Math.round(v*10)/10;};
  return {positionX:fit(from.positionX+share(dx,bounds.width)),positionY:fit(from.positionY+share(dy,bounds.height))};
}
// Returns the caption box center within the visible picture. The vertical setting places
// size.anchor (px from the box top; default the box middle) on positionY. The overlay passes the
// middle of the bottom row, so the dialogue line stays put while music or effect rows appear
// above it (field validation 2026-11-29). Clamp the measured box to the intersection of video
// and viewport, including fullscreen.
export function captionPosition(settings,bounds,size){
  const width=Math.max(0,bounds.width),height=Math.max(0,bounds.height);
  const halfW=Math.min(width,Math.max(0,size.width))/2,boxH=Math.min(height,Math.max(0,size.height));
  // The anchor may lie below the box: an empty dialogue slot kept free under music or effect rows.
  const anchor=Number.isFinite(size.anchor)?Math.max(0,size.anchor):Math.max(0,size.height)/2;
  const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
  return {left:bounds.left+clamp(width*settings.positionX/100,halfW,width-halfW),top:bounds.top+clamp(height*settings.positionY/100-anchor,0,height-boxH)+boxH/2};
}
// While YouTube's controls are showing, a caption box overlapping the control bar moves up above it
// (like YouTube's own captions) and comes back when they hide; it never leaves the picture top.
// position is the box center from captionPosition; controlTop is the bar's top edge in the same
// coordinates, or null when the controls are hidden. Patch by Antigravity review, 2026-11-30.
export function avoidControlBar(position,boxHeight,bounds,controlTop,margin=8){
  if(!position||!Number.isFinite(position.top)||!Number.isFinite(controlTop)||!bounds||!Number.isFinite(bounds.top)||!Number.isFinite(bounds.height)||bounds.height<=0)return position;
  if(!Number.isFinite(boxHeight)||boxHeight<=0)return position;
  const halfH=Math.min(bounds.height,boxHeight)/2,gap=Number.isFinite(margin)?Math.max(0,margin):8;
  const maxCenter=controlTop-gap-halfH;
  if(position.top<=maxCenter)return position;
  const minCenter=bounds.top+halfH;
  return {left:position.left,top:Math.min(position.top,Math.max(minCenter,maxCenter))};
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateDocument,parseDocument,youtubeId,readyDocument,captionKey,activeCues,captionSize,cueLoudness,loudnessContext,speakerTurns,speakerMark,trimVolumeProfile,updateCaptionSizes,captionText,musicContinuations,similarMusic,captionPosition,hideContinuingMusic,presetSettings,resetDisplaySettings,SETTING_PRESETS,textUnits,splitLongText,displayDocument,LINE_UNITS,MAX_LINES,soundNotation,subtitleFile,normalizeSettings,DEFAULT_SETTINGS} from './core.js';
// The pre-2026-11-29 default strength ("보통"), kept where a test checks the size arithmetic.
const STRONG={...DEFAULT_SETTINGS,effectStrength:1};
const cue=(patch={})=>({id:'speech-1',start:0,end:4,text:'안녕하세요.',kind:'speech',dbfs:-20,relative_db:0,scale:1,confidence:.9,source:'test',review_required:true,...patch});
const doc=(cues=[cue()],patch={})=>({schema_version:'1.0',video_id:'abcdefghijk',title:'검증 자막',duration:10,cues,warnings:[],metadata:{},...patch});
test('normalizes and sorts without accepting invalid times or text',()=>{
  assert.equal(validateDocument(doc([cue({id:'late',start:5,end:8}),cue()])).cues[0].id,'speech-1');
  for(const patch of [{start:NaN},{start:Infinity},{start:-1},{end:0},{end:11},{text:''},{text:'x'.repeat(2001)},{kind:'script'},{scale:1.56},{dbfs:-121},{relative_db:121},{id:'x'.repeat(101)}])assert.throws(()=>validateDocument(doc([cue(patch)])),JSON.stringify(patch));
  assert.throws(()=>validateDocument(doc([cue(),cue()])));
  assert.throws(()=>validateDocument(doc([],{duration:0})));
  assert.throws(()=>validateDocument(doc([],{video_id:'bad'})));
  assert.throws(()=>validateDocument(doc(Array.from({length:10001},(_,i)=>cue({id:String(i)})))));
});
test('import keeps hostile strings literal and bounds JSON',()=>{
  const text='<img src=x onerror=alert(1)>',parsed=parseDocument(JSON.stringify(doc([cue({text})])));
  assert.equal(parsed.cues[0].text,text);
  assert.throws(()=>parseDocument('<html>'));
  assert.throws(()=>parseDocument(' '.repeat(10*1024*1024+1)));
  assert.throws(()=>validateDocument(doc([cue({words:[{start:3,end:2,text:'oops'}]})])));
  assert.throws(()=>validateDocument(doc([cue({words:[{start:0,end:0,text:''}]})])));
});
test('YouTube links accept watch/shorts/share/live and reject foreign origins',()=>{
  for(const url of ['https://www.youtube.com/watch?v=abcdefghijk','https://m.youtube.com/shorts/abcdefghijk','https://youtu.be/abcdefghijk?t=42','https://www.youtube.com/live/abcdefghijk'])assert.equal(youtubeId(url),'abcdefghijk');
  for(const url of ['https://youtube.com.evil.com/watch?v=abcdefghijk','javascript:alert(1)','https://www.youtube.com/watch?v=short','https://example.com/abcdefghijk'])assert.equal(youtubeId(url),null);
});
test('sync uses absolute currentTime, offset, filters, seek, and half-open ends',()=>{
  const d=doc([cue(),cue({id:'sound',kind:'sound',start:2,end:3,text:'문 닫힘'})]);
  assert.equal(activeCues(d,0,DEFAULT_SETTINGS).length,1);
  assert.equal(activeCues(d,2.5,DEFAULT_SETTINGS).length,2);
  assert.equal(activeCues(d,4,DEFAULT_SETTINGS).length,0);
  assert.equal(activeCues(d,4,{...DEFAULT_SETTINGS,offset:1}).length,1);
  assert.equal(activeCues(d,2.5,{...DEFAULT_SETTINGS,showSpeech:false}).at(0).kind,'sound');
  assert.equal(activeCues(d,2.5,{...DEFAULT_SETTINGS,enabled:false}).length,0);
  assert.equal(activeCues(d,1,DEFAULT_SETTINGS).at(0).id,'speech-1');
});
test('simultaneous captions stack music, then effects, then dialogue at the bottom, whatever started first',()=>{
  const d=doc([cue({id:'s',start:0,end:4}),cue({id:'fx',kind:'sound',start:1,end:3,text:'문 닫힘'}),cue({id:'m',kind:'music',start:2,end:5,text:'피아노 연주'}),cue({id:'s2',start:2.5,end:3})]);
  assert.deepEqual(activeCues(d,2.6,DEFAULT_SETTINGS).map(c=>c.id),['m','fx','s','s2']);
  const later=doc([cue({id:'fx',kind:'sound',start:0,end:4,text:'박수'}),cue({id:'s',start:1,end:3})]);
  assert.deepEqual(activeCues(later,2,DEFAULT_SETTINGS).map(c=>c.id),['fx','s']);
});
test('dragging moves the captions by the pointer movement as a share of the picture',async()=>{
  const {dragPosition}=await import('./core.js');
  const bounds={left:0,top:0,width:800,height:400},from={positionX:50,positionY:88};
  assert.deepEqual(dragPosition(from,80,-100,bounds),{positionX:60,positionY:63});
  assert.deepEqual(dragPosition(from,3,1,bounds),{positionX:50.4,positionY:88.3});
  assert.deepEqual(dragPosition(from,3,1,bounds,true),{positionX:50,positionY:88});
  // Past an edge the value stops at 0 or 100 %.
  assert.deepEqual(dragPosition(from,-2000,500,bounds),{positionX:0,positionY:100});
  assert.deepEqual(dragPosition(from,10,10,{width:0,height:0}),from);
  assert.deepEqual(normalizeSettings({...DEFAULT_SETTINGS,...dragPosition(from,80,-100,bounds,true)}).positionY,63);
});
test('the dialogue row stays on the chosen height when rows are added above it',()=>{
  const bounds={left:0,top:0,width:1000,height:500},settings={...DEFAULT_SETTINGS,positionY:80};
  // One 40 px row: its middle sits on 80 % (400 px), as before.
  assert.equal(captionPosition(settings,bounds,{width:300,height:40,anchor:20}).top,400);
  assert.deepEqual(captionPosition(settings,bounds,{width:300,height:40}),captionPosition(settings,bounds,{width:300,height:40,anchor:20}));
  // A music row added above: the box grows upward, the bottom row's middle stays at 400 px.
  const two=captionPosition(settings,bounds,{width:300,height:86,anchor:66});
  assert.equal(two.top-86/2+66,400);
  // Still kept inside the picture.
  assert.equal(captionPosition({...settings,positionY:2},bounds,{width:300,height:86,anchor:66}).top,43);
  assert.equal(captionPosition({...settings,positionY:100},bounds,{width:300,height:86,anchor:66}).top,500-43);
  // Only a music row while dialogue is silent: the anchor lies below the box (the empty dialogue
  // slot), so the music row stays where it will sit once dialogue appears under it.
  const alone=captionPosition(settings,bounds,{width:300,height:40,anchor:66});
  // Same box top (the music row) in both cases: 400 - 66 = 334 px.
  assert.equal(alone.top-20,334);assert.equal(two.top-43,334);
});
test('volume typography preserves distinctions and honors strength zero',()=>{
  const quiet=cue({scale:.75}),loud=cue({scale:1.55});
  assert.ok(captionSize(quiet)<captionSize(loud));
  // Quiet lines keep the chosen size; the default strength is "약하게".
  assert.equal(captionSize(quiet),14);assert.equal(DEFAULT_SETTINGS.effectStrength,.5);assert.equal(normalizeSettings({}).effectStrength,.5);
  assert.equal(captionSize(quiet,{...DEFAULT_SETTINGS,effectStrength:0}),14);
  assert.equal(captionSize(loud,{...DEFAULT_SETTINGS,effectStrength:0}),14);
  assert.equal(captionSize(loud,{...DEFAULT_SETTINGS,effectStrength:.5}),17.8);
  assert.equal(normalizeSettings({baseSize:100,offset:-100}).baseSize,28);
  assert.equal(normalizeSettings({baseSize:100,offset:-100}).offset,-30);
});
test('three levels expose different amount of sound information',()=>{
  const c=cue({kind:'sound',text:'문이 세게 닫힘',details:'가까운 곳에서 날카롭게 울림'});
  // Effects keep their name at every level (2026-11-29); only "rich" adds the longer description.
  assert.equal(captionText(c,'simple'),'♪ 문이 세게 닫힘 ♪');assert.equal(captionText(cue({kind:'music',text:'배경 음악이 이어짐'}),'simple'),'♬ 배경 음악이 이어짐 ♬');
  assert.equal(captionText(c,'standard'),'♪ 문이 세게 닫힘 ♪');
  assert.match(captionText(c,'rich'),/가까운 곳/);assert.doesNotMatch(captionText(c,'simple'),/가까운 곳/);
  assert.equal(captionText(cue(),'simple'),'안녕하세요.');
  // "Simple" leaves out rows that only say the music goes on.
  assert.equal(hideContinuingMusic('simple'),true);assert.equal(hideContinuingMusic('standard'),false);assert.equal(hideContinuingMusic('rich'),false);
});

test('"rich" never shows how a cue was analysed; the note stays in the record (expert, 2026-11-29)',()=>{
  // Exactly what 0.4.6 stored as details (browser-engine-signal.js).
  const hydrogen='Gemini 4 Hydrogen 음악 설명 · 시각은 약 1초 단위 추정입니다.';
  const named='AI 음향 분류(AST: 노크)가 찾은 소리에 Gemini 4 Hydrogen이 붙인 이름입니다. 시각은 혼합 음량으로 보정한 추정입니다.';
  const ast='AI 음향 분류 추정 · 최대 2초 구간의 혼합 음량으로 시각을 보정하며 실제 발음 시각과 차이가 있습니다.';
  const cached=[cue({id:'m',kind:'music',text:'♬ 경쾌한 배경 음악 ♬',details:hydrogen}),cue({id:'n',kind:'sound',text:'문 두드리는 소리',details:named}),cue({id:'a',kind:'sound',text:'똑똑',details:ast}),cue({id:'d',kind:'sound',text:'문이 세게 닫힘',details:'가까운 곳에서 날카롭게 울림'})];
  // Cached documents are drawn without validation: the note is not drawn.
  for(const c of cached.slice(0,3))assert.equal(captionText(c,'rich'),captionText(c,'standard'));
  // Validation moves the note out of details; a real description stays.
  const [m,n,a,d]=validateDocument(doc(cached)).cues;
  assert.deepEqual([m,n,a].map(c=>[c.details,c.analysis_note]),[[undefined,hydrogen],[undefined,named],[undefined,ast]]);
  assert.equal(d.details,'가까운 곳에서 날카롭게 울림');assert.equal(d.analysis_note,undefined);
  assert.equal(captionText(d,'rich'),'♪ 문이 세게 닫힘 ♪ · 가까운 곳에서 날카롭게 울림');
  assert.doesNotMatch([m,n,a,d].map(c=>captionText(c,'rich')).join('\n'),/Gemini|AST|AI 음향|추정/);
  // A note written as analysis_note is kept as given.
  assert.equal(validateDocument(doc([cue({kind:'music',text:'♬ 피아노 ♬',analysis_note:'메모'})])).cues[0].analysis_note,'메모');
  assert.throws(()=>validateDocument(doc([cue({analysis_note:'x'.repeat(1001)})])));
});
test('dialogue already burned into the picture is hidden unless the viewer asks for it',()=>{
  const d=doc([cue({id:'ocr',source:'screen-ocr'}),cue({id:'fill',start:0,end:4,source:'youtube-auto-caption',text:'화면에 없는 말'}),cue({id:'fx',kind:'sound',start:0,end:4,text:'박수',source:'screen-ocr'})]);
  assert.deepEqual(activeCues(d,1,DEFAULT_SETTINGS).map(c=>c.id),['fx','fill']);
  assert.deepEqual(activeCues(d,1,{...DEFAULT_SETTINGS,hideScreenSpeech:false}).map(c=>c.id).sort(),['fill','fx','ocr']);
  assert.equal(normalizeSettings({}).hideScreenSpeech,true);assert.equal(normalizeSettings({hideScreenSpeech:false}).hideScreenSpeech,false);
  // The source survives validation, so stored analyses keep the rule.
  assert.equal(validateDocument(d).cues.find(c=>c.id==='ocr').source,'screen-ocr');
});
test('presets set only what they name; full reset keeps the analysis and editing switches',()=>{
  const mine=normalizeSettings({typographyVersion:3,baseSize:18,positionY:40,textColor:'#ffff00',autoAnalyze:false,editMode:true,showMusic:true});
  const speech=presetSettings(mine,'speech');
  assert.deepEqual([speech.showSpeech,speech.showSound,speech.showMusic,speech.infoLevel,speech.effectStrength],[true,true,false,'simple',0]);
  assert.deepEqual([speech.baseSize,speech.positionY,speech.textColor,speech.autoAnalyze],[18,40,'#ffff00',false]);
  assert.equal(presetSettings(mine,'screen').showSpeech,false);assert.equal(presetSettings(mine,'sound').showMusic,true);
  assert.throws(()=>presetSettings(mine,'nope'));
  assert.equal(Object.keys(SETTING_PRESETS).length,3);
  const reset=resetDisplaySettings({...mine,soundPositionX:20,soundPositionY:30});
  assert.deepEqual([reset.baseSize,reset.positionY,reset.textColor,reset.soundPositionY],[14,88,DEFAULT_SETTINGS.textColor,null]);
  assert.deepEqual([reset.autoAnalyze,reset.editMode,reset.enabled],[false,true,true]);
});
test('music and effect rows keep their own place only once both coordinates are set',()=>{
  assert.deepEqual([normalizeSettings({}).soundPositionX,normalizeSettings({}).soundPositionY],[null,null]);
  assert.deepEqual([normalizeSettings({soundPositionX:20,soundPositionY:'30'}).soundPositionX,normalizeSettings({soundPositionX:20,soundPositionY:'30'}).soundPositionY],[20,30]);
  assert.equal(normalizeSettings({soundPositionX:20,soundPositionY:null}).soundPositionY,null);
  assert.equal(normalizeSettings({soundPositionX:-5,soundPositionY:140}).soundPositionY,100);
  assert.equal(normalizeSettings({soundPositionX:'',soundPositionY:''}).soundPositionX,null);
});
test('dialogue longer than two lines is shown in parts timed by their share of the text',()=>{
  assert.equal(textUnits('가나다'),3);assert.ok(Math.abs(textUnits('a b')-1.4)<1e-9);
  const short='오늘은 편의점에 가 보겠습니다.';assert.deepEqual(splitLongText(short),[short]);
  const long='외국인 관광객들이 일정을 마치고 밤만 되면 찾아가는 곳이 있다고 합니다. 바로 우리 동네 편의점인데요, 요즘 명동 편의점은 밤마다 붐빈다고 해요.';
  const parts=splitLongText(long);
  assert.ok(parts.length>=2);assert.equal(parts.join(' '),long);
  for(const p of parts)assert.ok(textUnits(p)<=LINE_UNITS*MAX_LINES,p);
  // Cuts prefer sentence ends.
  assert.match(parts[0],/[.,]$/);
  const d=validateDocument(doc([cue({id:'long',start:10,end:22,text:long,speaker:'A'}),cue({id:'quick',start:30,end:31,text:long}),cue({id:'fx',kind:'sound',start:10,end:12,text:'문 닫힘'})],{duration:40}));
  const view=displayDocument(d),pieces=view.cues.filter(c=>c.part_of==='long');
  assert.equal(pieces.length,parts.length);assert.equal(pieces[0].id,'long');assert.equal(pieces[1].id,'long~2');
  assert.equal(pieces[0].start,10);assert.equal(pieces.at(-1).end,22);
  for(let i=1;i<pieces.length;i++)assert.equal(pieces[i].start,pieces[i-1].end);
  // Too short in time to split: kept whole (it wraps instead).
  assert.equal(view.cues.filter(c=>c.id.startsWith('quick')).length,1);
  assert.equal(displayDocument(d),view);
  // Written line breaks in reviewed captions within two lines are kept as they are.
  const reviewed=validateDocument(doc([cue({text:'올해 한국을 방문한\n외국인 관광객의 수가'})]));
  assert.equal(displayDocument(reviewed).cues[0].text,'올해 한국을 방문한\n외국인 관광객의 수가');
  // Only the first part carries the speaker-change mark.
  const turn=validateDocument(doc([cue({id:'a',start:0,end:2,text:'네.',speaker:'A'}),cue({id:'b',start:2,end:14,text:long,speaker:'B'})],{duration:20}));
  const shown=displayDocument(turn).cues.filter(c=>c.part_of==='b');
  assert.equal(speakerMark(turn,shown[0]),'/ ');assert.equal(speakerMark(turn,shown[1]),'');
});
test('SRT/VTT flatten overlapping sound and speech and neutralize HTML markup',()=>{
  const d=doc([cue({text:'<b>안녕</b>'}),cue({id:'effect',kind:'sound',start:1,end:2,text:'[문 닫힘]'})]);
  const srt=subtitleFile(d,'srt');assert.match(srt,/00:00:01,000 --> 00:00:02,000\n‹b›안녕‹\/b›\n♪ 문 닫힘 ♪/);assert.doesNotMatch(srt,/<b>/);assert.match(srt,/00:00:02,000 --> 00:00:04,000/);
  assert.ok(subtitleFile(d,'vtt').startsWith('WEBVTT\n\n'));assert.equal(JSON.parse(subtitleFile(d,'json')).cues[0].text,'<b>안녕</b>');
});
test('studio and extension share byte-identical core logic',async()=>{for(const name of ['core.js','caption-style.js'])assert.equal(await readFile(new URL('./'+name,import.meta.url),'utf8'),await readFile(new URL('../web/'+name,import.meta.url),'utf8'),name);});

const profile=[{time:1,scale:.75,dbfs:-50},{time:2,scale:1.55,dbfs:-10},{time:3,scale:1,dbfs:-30}];
test('legacy font preferences migrate to half size once, retaining dynamic ratios',()=>{
  for(const size of [16,28,40,56]){
    const migrated=normalizeSettings({baseSize:size});
    assert.equal(migrated.baseSize,size/2);assert.equal(migrated.typographyVersion,3);
    assert.deepEqual(normalizeSettings(migrated),migrated);
    for(const scale of [.75,1,1.55])assert.ok(Math.abs(captionSize(cue({scale}),{...migrated,effectStrength:1})-size*Math.max(1,scale)/2)<.051);
  }
  assert.equal(normalizeSettings().baseSize,14);
  assert.equal(normalizeSettings({typographyVersion:2,baseSize:18}).baseSize,18);
  assert.equal(normalizeSettings({typographyVersion:3,baseSize:18}).baseSize,18);
});
test('a saved "보통" from before version 3 moves to the new default once; chosen strengths stay',()=>{
  // The panel saved every field, so anyone who opened it before 2026-11-29 holds the old default 1.
  assert.equal(normalizeSettings({typographyVersion:2,effectStrength:1}).effectStrength,.5);
  assert.equal(normalizeSettings({effectStrength:1}).effectStrength,.5);
  for(const strength of [0,1.5,2])assert.equal(normalizeSettings({typographyVersion:2,effectStrength:strength}).effectStrength,strength);
  // After migration "보통" can be chosen again and is kept.
  const chosen=normalizeSettings({typographyVersion:3,effectStrength:1});
  assert.equal(chosen.effectStrength,1);assert.equal(normalizeSettings(chosen).effectStrength,1);
});
test('continuing music with a reworded description is shown as ♬♬, a new song or one after a pause in full',()=>{
  assert.ok(similarMusic('경쾌한 음악','♬ 경쾌한 그런 음악 ♬'));
  // The two consecutive pieces in the reviewed 14F demo captions (2026-11-29).
  assert.ok(similarMusic('♬ 경쾌한 분위기의 배경 음악 ♬','♬ 경쾌한 배경 음악 ♬'));
  assert.ok(similarMusic('배경 음악','♬ 배경 음악 ♬'));
  assert.ok(!similarMusic('잔잔한 피아노 연주','경쾌한 기타 연주'));
  assert.ok(!similarMusic('경쾌한 음악','긴장감 있는 음악'));
  // Shared words alone do not make two descriptions the same music.
  assert.ok(!similarMusic('경쾌한 배경 음악','잔잔한 배경 음악'));
  assert.ok(!similarMusic('♬ 긴장감 있는 오케스트라 배경 음악 ♬','♬ 잔잔한 일렉트로닉 배경 음악 ♬'));
  assert.ok(!similarMusic('','경쾌한 음악'));
  const music=(id,start,end,text)=>cue({id,kind:'music',start,end,text});
  const d=validateDocument(doc([
    music('a',0,30,'경쾌한 음악'),music('b',30,60,'경쾌한 그런 음악'),music('c',60.5,70,'경쾌한 리듬의 그런 음악'),
    music('d',70,80,'긴장감 있는 현악기 연주'),music('e',85,90,'긴장감 있는 현악기 연주'),cue({id:'s',start:31,end:33})
  ],{duration:100}));
  const continuing=musicContinuations(d),by=id=>d.cues.find(c=>c.id===id);
  assert.deepEqual(d.cues.filter(c=>continuing.has(c)).map(c=>c.id),['b','c']);
  assert.equal(musicContinuations(d),continuing);
  for(const level of ['simple','standard','rich'])assert.equal(captionText(by('b'),level,true),'♬♬');
  assert.equal(captionText(by('d'),'standard',continuing.has(by('d'))),'♬ 긴장감 있는 현악기 연주 ♬');
  assert.equal(captionText(by('e'),'standard',continuing.has(by('e'))),'♬ 긴장감 있는 현악기 연주 ♬');
  assert.equal(captionText(by('s'),'standard',true),'안녕하세요.');
  assert.equal(musicContinuations(null).size,0);
  // Each continuing cue points at the first cue of its run.
  assert.equal(continuing.get(by('c')),by('a'));
  // A follow-up made only of shared words adds nothing and continues the music.
  assert.ok(similarMusic('경쾌한 음악','배경 음악이 이어짐'));
  assert.ok(similarMusic('배경 음악','음악이 이어짐'));
  assert.ok(!similarMusic('배경 음악','경쾌한 음악'));
  // A music cue corrected by hand is always shown as written.
  const edited=validateDocument(doc([music('a',0,30,'경쾌한 음악'),cue({id:'b',kind:'music',start:30,end:60,text:'경쾌한 리듬 음악',user_edit:{original_text:'경쾌한 그런 음악'}})],{duration:100}));
  assert.equal(musicContinuations(edited).size,0);
  // The studio edits cues in place: a changed description is picked up without a new list.
  const live=validateDocument(doc([music('a',0,30,'경쾌한 음악'),music('b',30,60,'경쾌한 그런 음악')],{duration:100}));
  assert.equal(musicContinuations(live).size,1);
  live.cues[1].text='긴장감 있는 현악기 연주';
  assert.equal(musicContinuations(live).size,0);
  // File export keeps every description for reviewers.
  assert.match(subtitleFile(d,'srt'),/경쾌한 그런 음악/);
});
test('old cached music uses neutral wording without inventing an instrument or leaking failure text',()=>{
  const old=cue({kind:'music',text:'♪ 음악 · 악기·분위기 미확인',details:'프린터 소리',relative_db:-12});
  assert.equal(captionText(old,'rich'),'♬ 작게 들리는 배경 음악이 이어짐 ♬');
  assert.equal(captionText({...old,text:'♪ 피아노 연주 · 규칙적인 박자가 이어짐'},'standard'),'♬ 피아노 연주 · 규칙적인 박자가 이어짐 ♬');
});
test('corrected speech provenance survives validation and JSON export',()=>{
  const record={original_text:'입는 오시예요.',original_source:'faster-whisper',corrected_text:'입는 옷이에요.',reference_source:'youtube-human-caption',reference_video_id:'abcdefghijk',reference_start:0,reference_end:4,similarity:.85,original_words:[{start:0,end:1,text:'입는'}],word_timing_status:'cleared_after_source_correction'};
  const source=doc([cue({text:'입는 옷이에요.',speech_correction:record})]);
  assert.deepEqual(JSON.parse(subtitleFile(source,'json')).cues[0].speech_correction,record);
  assert.throws(()=>validateDocument(doc([cue({speech_correction:{...record,reference_video_id:'zzzzzzzzzzz'}})])));
});
test('whole-cue RMS scale stays fixed despite accents, seeking, offset and playback time',()=>{
  const c=validateDocument(doc([cue({scale:1.2,volume_profile:profile})])).cues[0];
  assert.deepEqual(c.volume_profile,profile);
  for(const time of [0,1,1.5,2,3,4,NaN])assert.equal(captionSize(c,STRONG,time),16.8);
  // Effects and music never change size, so a loud one cannot outgrow the dialogue.
  for(const kind of ['sound','music'])for(const settings of [DEFAULT_SETTINGS,STRONG,normalizeSettings({effectStrength:2})])assert.equal(captionSize({...c,kind,scale:1.55},settings,2),14);
  assert.equal(captionSize(c,{...STRONG,offset:2},3.5),16.8);
  assert.equal(captionSize(c,{...DEFAULT_SETTINGS,effectStrength:.5},2),15.4);
  assert.equal(captionSize(c,{...DEFAULT_SETTINGS,effectStrength:0},2),14);
  assert.equal(captionSize(c),15.4);
  assert.equal(captionSize(cue({scale:1.55}),STRONG,2),21.7);
  assert.deepEqual(JSON.parse(subtitleFile(doc([c]),'json')).cues[0].volume_profile,profile);
  assert.equal(captionSize(cue({volume_profile:[profile[0]]}),DEFAULT_SETTINGS,2),14);
  const empty=validateDocument(doc([cue({scale:1.55,volume_profile:[]})])).cues[0];
  assert.deepEqual(empty.volume_profile,[]);
  assert.equal(captionSize(empty,STRONG,2),21.7);
});
test('measured profile rejects malformed points, ranges, duplicate and unsorted times',()=>{
  const point={time:1,scale:1,dbfs:-20};
  const invalid=[null,{},Array(12003).fill(point),[null],[[]],[{...point,time:NaN}],[{...point,time:Infinity}],[{...point,time:-.1}],[{...point,time:4.06}],[{...point,scale:.74}],[{...point,scale:1.56}],[{...point,scale:NaN}],[{...point,dbfs:-121}],[{...point,dbfs:13}],[{...point,dbfs:NaN}],[{...point,dbfs:null}],[point,point],[{...point,time:2},point]];
  for(const volume_profile of invalid)assert.throws(()=>validateDocument(doc([cue({volume_profile})])));
  assert.equal(validateDocument(doc([cue({start:1,volume_profile:[{time:.96,scale:.75,dbfs:-120},{time:4.04,scale:1.55,dbfs:12}]})])).cues[0].volume_profile.length,2);
});
test('playhead updates reuse nodes and skip unchanged quantized sizes, restoring desired sizes before fit',()=>{
  const original=globalThis.getComputedStyle;
  globalThis.getComputedStyle=row=>({fontSize:row.style.fontSize});
  let measurements=0;
  const row={style:{fontSize:'0px',setProperty(name,value){if(name==='font-size')this.fontSize=value;}}};
  const box={children:[row],getBoundingClientRect(){measurements++;return {height:parseFloat(row.style.fontSize)*3};}};
  const c=cue({scale:1.55,volume_profile:profile});
  try{
    assert.equal(updateCaptionSizes(box,[c],STRONG,2,1,50,'wide'),true);
    const shrunk=parseFloat(row.style.fontSize);assert.ok(shrunk<21.5);
    const count=measurements;
    assert.equal(updateCaptionSizes(box,[c],STRONG,2,1,50,'wide'),false);
    assert.equal(measurements,count);
    assert.equal(updateCaptionSizes(box,[c],STRONG,2,1,500,'wide'),true);
    assert.equal(parseFloat(row.style.fontSize),21.5);
    assert.equal(updateCaptionSizes(box,[c],STRONG,1,1,500,'wide'),false);
    assert.equal(parseFloat(row.style.fontSize),21.5);
    assert.equal(box.children[0],row);
    updateCaptionSizes(box,[c],{...DEFAULT_SETTINGS,effectStrength:0},2,1,500,'wide');
    assert.equal(parseFloat(row.style.fontSize),14);
    updateCaptionSizes(box,[c],{...DEFAULT_SETTINGS,effectStrength:0,baseSize:40},2,1,500,'wide');
    assert.equal(parseFloat(row.style.fontSize),40);
    updateCaptionSizes(box,[c],STRONG,2,1,500,'wide');
    assert.equal(parseFloat(row.style.fontSize),21.5);
    // A quiet line keeps the chosen size instead of shrinking.
    const empty=cue({scale:.75,volume_profile:[]});
    updateCaptionSizes(box,[empty],STRONG,1,1,500,'wide');
    assert.equal(parseFloat(row.style.fontSize),14);
    const staticCount=measurements;
    assert.equal(updateCaptionSizes(box,[empty],STRONG,2,1,500,'wide'),false);
    assert.equal(measurements,staticCount);
  }finally{globalThis.getComputedStyle=original;}
});

test('playback only selects explicitly completed results, never legacy, pending or partial data',()=>{
  const document=doc(),entry={document,ready:true,displayVersion:2,origin:'analysis'},id=document.video_id;
  for(const phase of ['requesting','preparing','capturing','uploading','queued','running'])assert.equal(readyDocument(entry,{videoId:id,phase},id),null);
  assert.equal(readyDocument(entry,{videoId:id,phase:'done'},id),document);
  assert.equal(readyDocument(entry,{videoId:'zzzzzzzzzzz',phase:'running'},id),document);
  assert.equal(readyDocument({document},{},id),null);
  assert.equal(readyDocument({...entry,ready:false},{phase:'error'},id),null);
  assert.equal(readyDocument({...entry,ready:false},{phase:'cancelled'},id),null);
  assert.equal(readyDocument(entry,{},'zzzzzzzzzzz'),null);
  const partial={...entry,document:{...document,metadata:{partial:true,audio_analyzed:false}}};
  assert.equal(readyDocument(partial,{phase:'done'},id),null);
  assert.equal(readyDocument({...partial,origin:'import'},{},id),partial.document);
  // Streamed whole-video minutes stay visible while later minutes run, and after an interruption.
  const streamed={...entry,document:{...document,metadata:{partial:true,progressive:true,audio_analyzed:true,analysis_scope:'full-video'}}};
  for(const phase of ['preparing','running','cancelled','error','done'])assert.equal(readyDocument(streamed,{videoId:id,phase},id),streamed.document);
  assert.equal(readyDocument({...streamed,ready:false},{videoId:id,phase:'running'},id),null);
  assert.equal(readyDocument({...streamed,origin:'import',document:{...streamed.document,metadata:{partial:true,progressive:true,audio_analyzed:true}}},{videoId:id,phase:'running'},id),null);
  assert.equal(readyDocument({...streamed,document:{...streamed.document,metadata:{partial:true,progressive:true,audio_analyzed:false}}},{},id),null);
  assert.equal(captionKey(id),'cc:'+id);
});

test('timing edits clip measured curves with interpolated boundary points',()=>{
  const trimmed=trimVolumeProfile(profile,1.5,2.5);
  assert.deepEqual(trimmed.map(p=>p.time),[1.5,2,2.5]);
  assert.equal(trimmed[0].scale,1.15);
  assert.equal(trimmed[0].dbfs,-30);
  assert.equal(trimmed.at(-1).scale,1.275);
  assert.equal(validateDocument(doc([cue({start:1.5,end:2.5,volume_profile:trimmed})])).cues[0].volume_profile.length,3);
  assert.deepEqual(trimVolumeProfile(profile,0,.5).map(p=>p.scale),[.75,.75]);
  assert.equal(trimVolumeProfile(undefined,0,4),undefined);
});

test('position preferences are normalized and measured centers stay inside the video viewport',async()=>{
  const {captionPosition}=await import('./core.js');
  assert.equal(normalizeSettings().positionX,50);assert.equal(normalizeSettings().positionY,88);
  assert.equal(normalizeSettings({positionX:-4,positionY:'120'}).positionX,0);assert.equal(normalizeSettings({positionX:-4,positionY:'120'}).positionY,100);
  assert.equal(normalizeSettings({positionX:NaN,positionY:null}).positionY,88);
  const bounds={left:20,top:30,width:300,height:160},size={width:200,height:60};
  assert.deepEqual(captionPosition({...DEFAULT_SETTINGS,positionX:0,positionY:0},bounds,size),{left:120,top:60});
  assert.deepEqual(captionPosition({...DEFAULT_SETTINGS,positionX:100,positionY:100},bounds,size),{left:220,top:160});
  assert.deepEqual(captionPosition(DEFAULT_SETTINGS,{left:0,top:0,width:1920,height:1080},{width:600,height:100}),{left:960,top:950.4});
  assert.deepEqual(captionPosition(DEFAULT_SETTINGS,{left:0,top:0,width:80,height:40},{width:200,height:90}),{left:40,top:20});
});
test('가치봄식 소리 표기: effects ♪…♪, background music ♬…♬, idempotent for any stored form',()=>{
  for(const text of ['문 닫히는 소리','[문 닫히는 소리]','♪ 문 닫히는 소리 ♪','♬문 닫히는 소리♬'])assert.equal(soundNotation('sound',text),'♪ 문 닫히는 소리 ♪');
  for(const text of ['배경 음악이 이어짐','♪ 배경 음악이 이어짐','[♪ 배경 음악이 이어짐]','♬ 배경 음악이 이어짐 ♬'])assert.equal(soundNotation('music',text),'♬ 배경 음악이 이어짐 ♬');
  assert.equal(soundNotation('speech','♪ 노래 가사 ♪'),'♪ 노래 가사 ♪');
  assert.equal(captionText(cue({kind:'music',text:'♬ 피아노 연주 ♬',details:'잔잔함'}),'rich'),'♬ 피아노 연주 ♬ · 잔잔함');
  assert.match(subtitleFile(doc([cue({id:'m',kind:'music',start:0,end:2,text:'♪ 배경 음악이 이어짐'})]),'srt'),/♬ 배경 음악이 이어짐 ♬/);
});
test('caption size follows the loud part of a line against the video typical dialogue',()=>{
  // Reference -22 dBFS: a cue's relative_db is its whole-line level above it.
  const line=(id,levels,kind='speech')=>{const points=levels.map((dbfs,i)=>({time:i*.1,scale:1,dbfs}));points.push({...points.at(-1),time:levels.length*.1});const mean=10*Math.log10(levels.reduce((s,v)=>s+10**(v/10),0)/levels.length);return cue({id,kind,start:0,end:levels.length*.1,dbfs:mean,relative_db:mean+22,volume_profile:points});};
  // A shout inside a line with pauses: whole-line average stays low, the loud part does not.
  const shout=line('shout',[-70,-70,-30,-30,-14,-14,-14,-14]);
  assert.ok(Math.abs(cueLoudness(shout)-8)<1e-9);
  assert.ok(cueLoudness(shout)>shout.relative_db);
  const normal=['a','b','c'].map(id=>line(id,[-20,-20,-20,-20]));
  const d={cues:[...normal,shout,line('m',[-30,-30,-30,-30],'music')]};
  const context=loudnessContext(d);assert.equal(context.center,2);
  assert.equal(loudnessContext(d),context);
  assert.equal(captionSize(normal[0],DEFAULT_SETTINGS,0,context),14);
  // +6 dB over typical dialogue: 1 + 6/12 = 1.5x at "보통", 1.25x at the default "약하게".
  assert.equal(captionSize(shout,STRONG,0,context),21);
  assert.equal(captionSize(shout,DEFAULT_SETTINGS,0,context),17.5);
  // Quieter dialogue and any music keep the chosen size (field validation 2026-11-29).
  for(const settings of [DEFAULT_SETTINGS,STRONG,normalizeSettings({effectStrength:2})]){
    assert.equal(captionSize(d.cues.at(-1),settings,0,context),14);
    assert.equal(captionSize(line('q',[-22,-22,-22,-22]),settings,0,context),14);
  }
  assert.equal(captionSize(line('x',[0,0,0,0]),STRONG,0,context),22.4);
  assert.equal(captionSize(line('fx',[0,0,0,0],'sound'),STRONG,0,context),14);
  // Effect strength scales the difference; 0 keeps every line at the chosen size.
  assert.equal(captionSize(shout,{...DEFAULT_SETTINGS,effectStrength:0},0,context),14);
  assert.equal(captionSize(shout,{...DEFAULT_SETTINGS,effectStrength:.5},0,context),17.5);
  assert.equal(captionSize(shout,normalizeSettings({effectStrength:2}),0,context),28);
  assert.equal(normalizeSettings({effectStrength:1.5}).effectStrength,1.5);
  assert.equal(normalizeSettings({effectStrength:3}).effectStrength,.5);
  // Without a loudness context (or loudness data) the stored analyzer scale is used, never below 1.
  assert.equal(captionSize(shout,STRONG),Math.round(14*Math.max(1,shout.scale)*10)/10);
  assert.equal(captionSize(cue({dbfs:null,relative_db:null,scale:1.2}),STRONG,0,context),16.8);
  assert.equal(captionSize(cue({dbfs:null,relative_db:null,scale:.8}),STRONG,0,context),14);
  assert.equal(loudnessContext({}),null);
  assert.equal(loudnessContext({cues:[]}).center,0);
});
test('a dialogue line starts with "/ " only when someone other than the previous speaker says it',()=>{
  const line=(id,start,speaker)=>cue({id,start,end:start+1,text:`대사 ${id}`,...(speaker?{speaker}:{})});
  const d=doc([line('a',0,'주인'),line('b',2,'주인'),line('c',4,'손님'),line('d',6),line('e',8,'손님'),line('f',10,'주인'),cue({id:'m',kind:'music',start:4,end:9,text:'♬ 피아노 연주 ♬',speaker:'주인'})],{duration:20});
  const checked=validateDocument(d);
  assert.equal(checked.cues.find(c=>c.id==='c').speaker,'손님');assert.equal(checked.cues.find(c=>c.id==='m').speaker,undefined);
  assert.deepEqual([...speakerTurns(checked)].sort(),['c','f']);
  assert.equal(speakerMark(checked,checked.cues.find(c=>c.id==='c')),'/ ');
  assert.equal(speakerMark(checked,checked.cues.find(c=>c.id==='a')),'');
  assert.equal(speakerMark(checked,checked.cues.find(c=>c.id==='d')),'');
  const srt=subtitleFile(checked,'srt');
  assert.ok(srt.includes('\n/ 대사 c\n'));assert.ok(!srt.includes('- 대사'));assert.match(srt,/\n대사 a\n/);assert.doesNotMatch(srt,/손님|주인/);
  assert.throws(()=>validateDocument(doc([line('x',0,'가'.repeat(41))])));
  assert.equal(speakerTurns({}).size,0);
});
test('captions move above a visible control bar without leaving the picture top',async()=>{
  const {avoidControlBar}=await import('./core.js');
  // Reproduces the 2026-11-30 measurement: player 1033x581, control bar top 522, caption height 124.
  const bounds={left:0,top:0,width:1033,height:581};
  const overlapping={left:516.5,top:469};
  const lifted=avoidControlBar(overlapping,124,bounds,522);
  assert.deepEqual(lifted,{left:516.5,top:452});
  assert.equal(lifted.top+124/2,522-8);
  // Controls hidden (null / undefined): keep the original position.
  assert.deepEqual(avoidControlBar(overlapping,124,bounds,null),overlapping);
  assert.deepEqual(avoidControlBar(overlapping,124,bounds,undefined),overlapping);
  // Already above the control bar (or exactly at the margin boundary): leave untouched.
  const upper={left:516.5,top:120};
  assert.deepEqual(avoidControlBar(upper,40,bounds,522),upper);
  const boundary={left:516.5,top:494};
  assert.deepEqual(avoidControlBar(boundary,40,bounds,522),boundary);
  // Empty box: leave untouched.
  assert.deepEqual(avoidControlBar(overlapping,0,bounds,522),overlapping);
  // Never rises past the top of the picture, even with a short/narrow player and non-zero bounds.top.
  const tight={left:0,top:20,width:320,height:120};
  const clamped=avoidControlBar({left:160,top:100},80,tight,80);
  assert.deepEqual(clamped,{left:160,top:60});
  assert.equal(clamped.top-80/2,tight.top);
  // Fullscreen and narrow player with captionPosition: lifts when shown and returns when hidden.
  const fsBounds={left:0,top:0,width:1920,height:1080};
  const fsBase=captionPosition({...DEFAULT_SETTINGS,positionX:50,positionY:94},fsBounds,{width:400,height:80,anchor:40});
  assert.deepEqual(avoidControlBar(fsBase,80,fsBounds,1019),{left:960,top:971});
  assert.deepEqual(avoidControlBar(fsBase,80,fsBounds,null),fsBase);
  const narrowBounds={left:0,top:0,width:360,height:202};
  const soundBase=captionPosition({...DEFAULT_SETTINGS,positionX:50,positionY:88},narrowBounds,{width:200,height:36,anchor:18});
  assert.deepEqual(avoidControlBar(soundBase,36,narrowBounds,160),{left:180,top:134});
});

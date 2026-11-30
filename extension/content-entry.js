import {normalizeSettings,youtubeId,readyDocument,activeCues,displayDocument,hideContinuingMusic,DEFAULT_SETTINGS,captionText,musicContinuations,speakerMark,updateCaptionSizes,loudnessContext,captionPosition,avoidControlBar,dragPosition,KIND_NAMES,captionKey,editKey,applyEdits} from './core.js';
import {createCaptionEditor,EDITOR_CSS,keepPointer} from './caption-editor.js';
import {createYouTubePanel} from './panel.js';
import {keepControlKeys} from './controls.js';
import {CAPTION_CSS,applyCaptionStyle,ensureCaptionFont} from './caption-style.js';
import {createCaptionCollector,nativeCaptionText} from './native-captions.js';
import {createFrameCollector} from './screen-frames.js';
import {extensionConnected,createSafeSend,disconnectMessage} from './connection.js';
(async()=>{
  const screenFrames=createFrameCollector();
  const references=createCaptionCollector();let autoRequestedAt=0;
  const panel=createYouTubePanel(()=>renderStatus());
  let settings=normalizeSettings(),doc=null,cacheEntry=null,video=null,videoId=null,host=null,root=null,captionBox=null,soundBox=null,toastBox=null,toastTimer=0,lastSignature='',captureActive=false,captureFrames=false,raf=0,loadToken=0,operation={phase:'idle'},hud=null,hudKey='',dismissedKey='',fontEpoch=0,edits=null,editor=null,editedBase=null,editedSource=null,editedDoc=null;
  const ccStyle=document.createElement('style');ccStyle.textContent='html[data-onsori-active="true"] .ytp-caption-window-container{visibility:hidden!important}';document.documentElement.append(ccStyle);
  // After an extension reload this script keeps running without Chrome APIs: detect it once,
  // stop the background checks and keep showing the captions that were already loaded.
  const runtime=()=>chrome.runtime,connected=()=>extensionConnected(runtime);
  let orphaned=false,inspectInterval=0,pageObserver=null,playerObserver=null,controlFrame=0;
  // Stops observing player class changes and cancels any queued control-bar re-render.
  function stopPlayerObserver(){playerObserver?.disconnect();playerObserver=null;cancelAnimationFrame(controlFrame);controlFrame=0;}
  function disconnect(){if(orphaned)return;const wasBusy=['requesting','preparing','capturing','uploading','queued','running'].includes(operation.phase)&&operation.videoId===videoId;orphaned=true;clearInterval(inspectInterval);pageObserver?.disconnect();stopPlayerObserver();captureActive=false;captureFrames=false;const message=disconnectMessage(wasBusy);operation={phase:'disconnected',videoId,message};dismissedKey='';panel.disconnect(message,()=>location.reload());render();renderStatus();}
  const safeSend=createSafeSend(runtime,disconnect);
  const isAd=()=>Boolean(video?.closest('.ad-showing,.ad-interrupting'));
  async function load(id){if(!connected()){disconnect();return;}const token=++loadToken;cacheEntry=null;doc=null;render();const key=id?captionKey(id):null,ek=id?editKey(id):null,data=await chrome.storage.local.get(['settings','operation',...(key?[key,ek]:[])]);if(token!==loadToken)return;settings=normalizeSettings(data.settings);syncFont();cacheEntry=key?data[key]||null:null;edits=ek?data[ek]||null:null;operation=data.operation||{phase:'idle'};doc=currentDocument(id);lastSignature='';render();renderStatus();}
  function createOverlay(player){host?.remove();host=document.createElement('onsori-captions');Object.assign(host.style,{position:'absolute',inset:'0',zIndex:'2147483000',pointerEvents:'none',display:'block'});root=host.attachShadow({mode:'open'});keepControlKeys(root);
    const style=document.createElement('style');style.textContent=`:host{contain:layout style;pointer-events:none}.captions{position:absolute;transform:translate(-50%,-50%);width:max-content;max-width:90%;display:flex;flex-direction:column;align-items:center;gap:6px}${CAPTION_CSS}.captions:not(.editable):not(.pass) .cue{pointer-events:auto;cursor:grab;touch-action:none;user-select:none}.captions.dragging .cue{cursor:grabbing;animation:none}.toast{position:absolute;top:10%;left:50%;transform:translateX(-50%);max-width:80%;background:rgba(20,20,21,.92);color:#ededed;font:600 14px/1.5 "Malgun Gothic","Apple SD Gothic Neo",sans-serif;padding:8px 14px;border-radius:8px;pointer-events:none;opacity:0;transition:opacity .15s}.toast.show{opacity:1}@media(prefers-reduced-motion:no-preference){.cue{animation:appear .12s ease-out}@keyframes appear{from{opacity:.4;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}}`;root.append(style);captionBox=document.createElement('div');captionBox.className='captions';captionBox.setAttribute('role','region');captionBox.setAttribute('aria-label','온소리 접근성 자막');root.append(captionBox);soundBox=document.createElement('div');soundBox.className='captions sounds';soundBox.setAttribute('role','region');soundBox.setAttribute('aria-label','온소리 음악·효과음 자막');root.append(soundBox);toastBox=document.createElement('div');toastBox.className='toast';toastBox.setAttribute('role','status');toastBox.setAttribute('aria-live','polite');root.append(toastBox);player.append(host);lastSignature='';
    for(const box of [captionBox,soundBox]){keepPointer(box);box.addEventListener('click',()=>{if(box.classList.contains('editable'))editor?.show();});enableDrag(box);}
    createStatus();createEditor();renderStatus();
    // Re-render on player class changes (e.g. ytp-autohide) so paused captions move with the control bar.
    stopPlayerObserver();
    playerObserver=new MutationObserver(()=>{if(!controlFrame&&!raf)controlFrame=requestAnimationFrame(()=>{controlFrame=0;render();});});
    playerObserver.observe(player,{attributes:true,attributeFilter:['class']});
  }
  // Drag the captions to move them (2026-11-29). Off in hand-correction mode, where a click opens
  // the editor. The position follows the pointer and is saved once, like the panel sliders.
  // Dragging a dialogue row moves the captions; dragging a music or effect row gives those rows a
  // place of their own (soundPositionX/Y) until "위치 초기화" puts them back above the dialogue.
  let drag=null,musicShown={video:null,runs:new Set(),full:new Set()};
  const boxes=()=>[captionBox,soundBox].filter(Boolean);
  // Over YouTube's control bar the captions let clicks through, so a caption overlapping the
  // seek bar never blocks it (review 2026-11-29).
  document.addEventListener('pointermove',event=>{if(!captionBox||drag)return;const r=video?.closest('#movie_player,.html5-video-player')?.querySelector('.ytp-chrome-bottom')?.getBoundingClientRect(),over=Boolean(r&&r.height&&event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top-6&&event.clientY<=r.bottom);for(const box of boxes())box.classList.toggle('pass',over);},{capture:true,passive:true});
  function enableDrag(box){
    box.addEventListener('pointerdown',event=>{
      const row=event.target.closest?.('.cue');if(event.button!==0||box.classList.contains('editable')||!row)return;
      const bounds=pictureBounds(),detached=settings.soundPositionY!=null;let target='main',from={positionX:settings.positionX,positionY:settings.positionY};
      if(box===soundBox){target='sound';from={positionX:settings.soundPositionX,positionY:settings.soundPositionY};}
      else if(!row.classList.contains('speech')&&!detached){
        // Detach: start from where the lowest music/effect row sits now (the sound box's anchor).
        const lowest=[...captionBox.querySelectorAll('.cue.sound,.cue.music')].at(-1)||row,r=lowest.getBoundingClientRect(),h=host.getBoundingClientRect();
        target='sound';from={positionX:(r.left+r.width/2-h.left-bounds.left)/Math.max(1,bounds.width)*100,positionY:(r.top+r.height/2-h.top-bounds.top)/Math.max(1,bounds.height)*100};
      }
      drag={id:event.pointerId,box,target,x:event.clientX,y:event.clientY,from,bounds,moved:false};box.setPointerCapture(event.pointerId);event.preventDefault();
    });
    const place=(target,position)=>target==='sound'?{soundPositionX:position.positionX,soundPositionY:position.positionY}:position;
    box.addEventListener('pointermove',event=>{if(!drag||drag.box!==box||event.pointerId!==drag.id)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y;if(!drag.moved&&Math.hypot(dx,dy)<4)return;drag.moved=true;box.classList.add('dragging');settings={...settings,...place(drag.target,dragPosition(drag.from,dx,dy,drag.bounds))};render();});
    const end=event=>{
      if(!drag||drag.box!==box||event.pointerId!==drag.id)return;const {moved,from,bounds,x,y,target}=drag;drag=null;box.classList.remove('dragging');
      if(box.hasPointerCapture(event.pointerId))box.releasePointerCapture(event.pointerId);if(!moved)return;
      // A cancelled drag (window switch, system gesture) puts the captions back; a finished one is saved.
      if(event.type==='pointercancel'){settings={...settings,...(target==='sound'&&box===captionBox?{soundPositionX:null,soundPositionY:null}:place(target,from))};render();return;}
      settings={...settings,...place(target,dragPosition(from,event.clientX-x,event.clientY-y,bounds,true))};render();safeSend({type:'SET_SETTINGS',settings});
    };
    box.addEventListener('pointerup',end);box.addEventListener('pointercancel',end);
  }
  // Keyboard shortcuts that also work in fullscreen (field validation 2026-11-29: changing a setting
  // meant leaving fullscreen). Alt+1/2/3 dialogue/effects/music on or off, Alt+0 positions back,
  // Alt+Up/Down base size. Ignored while typing in a field.
  const KIND_KEYS={Digit1:['showSpeech','대사'],Digit2:['showSound','효과음'],Digit3:['showMusic','음악']};
  function toast(message){if(!toastBox)return;toastBox.textContent=message;toastBox.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastBox?.classList.remove('show'),1600);}
  document.addEventListener('keydown',event=>{
    if(!event.altKey||event.ctrlKey||event.metaKey||orphaned||!videoId||!captionBox)return;
    const target=event.composedPath()[0];if(target?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName||''))return;
    let next=null,message='';
    if(KIND_KEYS[event.code]){const [key,name]=KIND_KEYS[event.code];next={...settings,[key]:!settings[key]};message=`${name} 자막 ${next[key]?'켬':'끔'}`;}
    else if(event.code==='Digit0'){next={...settings,positionX:DEFAULT_SETTINGS.positionX,positionY:DEFAULT_SETTINGS.positionY,soundPositionX:null,soundPositionY:null};message='자막 위치를 처음으로 되돌렸습니다';}
    else if(event.code==='ArrowUp'||event.code==='ArrowDown'){const size=Math.min(28,Math.max(8,Math.round(settings.baseSize)+(event.code==='ArrowUp'?1:-1)));next={...settings,baseSize:size};message=`기본 글자 크기 ${size}px`;}
    if(!next)return;event.preventDefault();event.stopPropagation();
    settings=normalizeSettings({...next,typographyVersion:DEFAULT_SETTINGS.typographyVersion});lastSignature='';render();toast(message);safeSend({type:'SET_SETTINGS',settings});
  },true);
  function createStatus(){
    // Sits over the video like the player's own controls, so it stays dark in both Chrome modes.
    const style=document.createElement('style');style.textContent=`.status{position:absolute;top:12px;left:12px;max-width:calc(100% - 24px);width:328px;box-sizing:border-box;background:rgba(20,20,21,.94);border:1px solid rgba(237,237,237,.14);border-radius:12px;padding:12px 16px;box-shadow:0 8px 24px rgba(0,0,0,.35);pointer-events:auto;color:#ededed;font:12px/1.6 "Malgun Gothic","Apple SD Gothic Neo",sans-serif;text-align:left}.status[hidden],.status [hidden]{display:none!important}.status-head{display:flex;justify-content:space-between;align-items:center;gap:8px}.status strong{font-size:13px;font-weight:600;color:#ededed}.status p{margin:8px 0;line-height:1.6;font-size:12px;color:#a1a1a6;word-break:keep-all;overflow-wrap:anywhere}.status .signal{color:#86dcb8}.status .signal[data-silent=true]{color:#f0c36d}.status meter,.status progress{display:block;width:100%;height:4px;margin:8px 0 0;-webkit-appearance:none;appearance:none;border:0;border-radius:2px;background:#2e2e31;overflow:hidden}.status progress::-webkit-progress-bar,.status meter::-webkit-meter-bar{background:#2e2e31;border:0;height:4px}.status progress::-webkit-progress-value,.status meter::-webkit-meter-optimum-value,.status meter::-webkit-meter-suboptimum-value{background:#a2efcd}.status .actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.status button{font:600 12px "Malgun Gothic","Apple SD Gothic Neo",sans-serif;cursor:pointer;border:1px solid rgba(237,237,237,.14);border-radius:8px;background:#2e2e31;color:#ededed;padding:8px 12px;transition:background-color .15s cubic-bezier(.22,1,.36,1)}.status button:hover{background:#3a3a3e}.status button:focus-visible{outline:2px solid #a2efcd;outline-offset:2px}.status .close{display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;background:transparent;color:#a1a1a6}.status .close:hover{background:#2e2e31;color:#ededed}.status[data-phase=error],.status[data-phase=disconnected]{border-color:rgba(255,158,163,.45)}.status[data-phase=error] strong,.status[data-phase=disconnected] strong{color:#ff9ea3}@media(max-width:480px){.status{top:8px;left:8px;max-width:calc(100% - 16px);padding:8px 12px}}`;root.append(style);
    hud=document.createElement('section');hud.className='status';hud.setAttribute('aria-label','온소리 작업 상태');hud.innerHTML='<div class="status-head"><strong></strong><button class="close" aria-label="진행 안내 접기"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M17 7 7 17M7 7l10 10"/></svg></button></div><p class="message" role="status"></p><p class="signal"></p><meter min="0" max="1" value="0" aria-label="탭 오디오 신호"></meter><progress max="1" value="0" aria-label="분석 진행률"></progress><div class="actions"><button data-action="STOP_CAPTURE">여기까지 녹음 · 분석</button><button data-action="CANCEL">취소</button><button data-action="REPLAY_CAPTURE">자막으로 다시 보기</button><button data-action="SHOW_STATUS">진행 상태 펼치기</button><button data-action="RELOAD_PAGE">이 탭 새로고침</button></div>';root.append(hud);
    hud.querySelector('.close').addEventListener('click',()=>{dismissedKey=hudKey;renderStatus();});
    hud.querySelectorAll('[data-action]').forEach(button=>button.addEventListener('click',async()=>{if(button.dataset.action==='SHOW_STATUS'){dismissedKey='';renderStatus();return;}if(button.dataset.action==='RELOAD_PAGE'){location.reload();return;}button.disabled=true;const result=await safeSend({type:button.dataset.action});button.disabled=false;if(!result?.ok){hud.querySelector('.message').textContent=result?.error||'확장 프로그램을 새로고침했다면 YouTube 페이지도 새로고침해 주세요.';}}));
  }
  function renderStatus(){if(!hud)return;const op=operation,recording=op.phase==='capturing',busy=['requesting','preparing','capturing','uploading','queued','running'].includes(op.phase);hudKey=[op.captureId||op.jobId||op.updatedAt,op.phase].join(':');editor?.sync();hud.hidden=editor?.isOpen()||op.phase==='disconnected'?!videoId||isAd():panel.isExpanded()||!videoId||op.videoId!==videoId||op.phase==='idle'||isAd();hud.dataset.phase=op.phase;const collapsed=dismissedKey===hudKey;const seconds=Math.max(0,Math.min(60,Math.floor((Date.now()-(op.startedAt||Date.now()))/1000)));
    hud.querySelector('strong').textContent=recording?`온소리 · 녹음 ${seconds} / 60초`:({waiting_permission:'온소리 · 녹음 연결',preparing:op.mode==='full'?'온소리 · 영상 전체 분석 준비':'온소리 · 녹음 준비',requesting:'온소리 · 분석 요청',uploading:'온소리 · 기기 내 분석 준비',queued:'온소리 · 분석 대기',running:'온소리 · 소리 분석 중',done:'온소리 · 자막 준비 완료',error:'온소리 · 확인이 필요합니다',cancelled:'온소리 · 취소됨',disconnected:'온소리 · 연결이 끊어졌습니다'})[op.phase]||'온소리';
    const message=hud.querySelector('.message');// A long gap between progress updates (server queue, slow device) is said so, with the wait so far
    // (field validation 2026-11-29: captions felt late while the server answered).
    const idle=busy&&!recording?Math.floor((Date.now()-(op.updatedAt||op.startedAt||Date.now()))/1000):0;message.textContent=(op.phase==='done'&&op.capture?'녹음한 구간에 자막을 적용했습니다. 다시 보기로 확인하세요.':op.message||'')+(idle>=15?' 다음 구간 결과를 기다리는 중입니다('+idle+'초). 분석이 끝난 구간의 자막은 먼저 표시됩니다.':'');message.hidden=collapsed;
    const signal=hud.querySelector('.signal'),silent=op.level?.silentSeconds>=5;signal.hidden=!recording||collapsed;signal.dataset.silent=String(silent);signal.textContent=silent?'소리 입력이 작거나 없습니다. 영상·탭의 음소거를 확인하세요.':op.level?.bytes>0?`소리 수신 중 · ${Math.round(op.level.bytes/1024)} KB`:'탭 오디오 신호를 확인하고 있습니다.';
    const meter=hud.querySelector('meter');meter.hidden=!recording||collapsed;meter.value=Math.min(1,Math.sqrt(op.level?.rms||0)*3);
    const progress=hud.querySelector('progress');progress.hidden=!busy||recording||collapsed;progress.value=op.progress||0;
    hud.querySelector('[data-action=STOP_CAPTURE]').hidden=!recording||collapsed;hud.querySelector('[data-action=CANCEL]').hidden=!busy||collapsed;hud.querySelector('[data-action=REPLAY_CAPTURE]').hidden=op.phase!=='done'||!(op.capture||op.mode==='full')||collapsed;hud.querySelector('[data-action=SHOW_STATUS]').hidden=!collapsed;hud.querySelector('[data-action=RELOAD_PAGE]').hidden=op.phase!=='disconnected'||collapsed;
  }
  // A newly loaded font changes text metrics, so rebuild and refit the visible rows.
  function syncFont(){ensureCaptionFont(document,settings).catch(()=>null);}
  document.fonts.addEventListener('loadingdone',event=>{if(event.fontfaces.some(face=>face.family.replace(/["']/g,'')===settings.fontFamily)){fontEpoch++;render();}});
  function snapshot(){return video&&videoId?{videoId,time:video.currentTime,paused:video.paused,rate:video.playbackRate,duration:video.duration,ended:video.ended,ad:isAd(),sampledAt:Date.now(),title:document.title.replace(/ - YouTube$/,'')}:null;}
  async function preparePlayback(message){inspect();if(!video||videoId!==message.videoId)throw new Error('영상이 바뀌었습니다. 원하는 영상에서 다시 시작해 주세요.');if(isAd())throw new Error('광고가 끝난 뒤 다시 시도해 주세요.');if(!Number.isFinite(video.duration))throw new Error('라이브 영상은 구간 녹음을 지원하지 않습니다. 일반 영상을 선택해 주세요.');video.playbackRate=1;let timeout;try{await Promise.race([video.play(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('영상 재생을 시작하지 못했습니다. 재생 버튼을 누른 뒤 다시 시도해 주세요.')),8000);})]);}finally{clearTimeout(timeout);}return snapshot();}
  function pictureBounds(){
    const hostRect=host.getBoundingClientRect(),rect=video?.getBoundingClientRect()||hostRect;
    let width=rect.width,height=rect.height,left=rect.left,top=rect.top;
    // YouTube contains the picture inside its video element when aspect ratios differ.
    if(video?.videoWidth&&video?.videoHeight){const scale=Math.min(width/video.videoWidth,height/video.videoHeight),w=video.videoWidth*scale,h=video.videoHeight*scale;left+=(width-w)/2;top+=(height-h)/2;width=w;height=h;}
    const x=Math.max(hostRect.left,left,0),y=Math.max(hostRect.top,top,0);
    return {left:x-hostRect.left,top:y-hostRect.top,width:Math.max(0,Math.min(left+width,hostRect.right,innerWidth)-x),height:Math.max(0,Math.min(top+height,hostRect.bottom,innerHeight)-y)};
  }
  // Hand edits sit on top of the analysis result; recompute only when either one changes.
  function currentDocument(id){const base=readyDocument(cacheEntry,operation,id);if(base!==editedBase||edits!==editedSource){editedBase=base;editedSource=edits;editedDoc=applyEdits(base,edits);}return editedDoc;}
  function createEditor(){const style=document.createElement('style');style.textContent=EDITOR_CSS;root.append(style);editor=createCaptionEditor(root,{state:()=>({doc,settings,video,videoId,edits,blocked:orphaned||captureActive||isAd()}),save:async next=>{if(!connected()){disconnect();throw new Error('확장 프로그램 연결이 끊겼습니다. 페이지를 새로고침해 주세요.');}await chrome.storage.local.set({[editKey(videoId)]:next});edits=next;lastSignature='';render();}});}
  // After a lost connection the page can still move to another video, so match the URL directly.
  function buildRows(box,list,level,continued){
    applyCaptionStyle(box,settings);box.replaceChildren();
    for(const cue of list){
      const row=document.createElement('div'),line=document.createElement('span');row.className=`cue ${cue.kind}`;row.dataset.id=cue.id;line.className='line';row.append(line);
      if(level!=='simple'){const label=document.createElement('span');label.className='label';label.textContent=KIND_NAMES[cue.kind];line.append(label);}
      const text=document.createElement('span');text.textContent=speakerMark(doc,cue)+captionText(cue,level,continued.has(cue));line.append(text);
      if(level==='rich'&&cue.review_required&&cue.kind!=='music'){const badge=document.createElement('span');badge.className='review';badge.textContent='검토 필요';line.append(badge);}
      box.append(row);
    }
  }
  const rowAnchor=row=>row?row.offsetTop+row.offsetHeight/2:undefined;
  // Returns the visible YouTube control bar's top edge in host coordinates, or null when hidden.
  function controlBarTop(){
    const player=video?.closest('#movie_player,.html5-video-player');
    if(!player||!host?.isConnected||player.classList.contains('ytp-autohide'))return null;
    const bar=player.querySelector('.ytp-chrome-bottom');if(!bar)return null;
    const r=bar.getBoundingClientRect();return r.width>0&&r.height>0?r.top-host.getBoundingClientRect().top:null;
  }
  function render(){
    doc=currentDocument(videoId);const active=Boolean(doc&&doc.video_id===videoId&&settings.enabled&&video&&!isAd()&&(!orphaned||youtubeId(location.href)===videoId));
    if(!captionBox){document.documentElement.removeAttribute('data-onsori-active');return;}
    // Long dialogue is shown in parts outside hand-correction mode (core.js displayDocument).
    const view=settings.editMode?doc:displayDocument(doc);let cues=active?activeCues(view,video.currentTime,settings):[];
    if(cues.some(c=>c.kind==='speech'))document.documentElement.setAttribute('data-onsori-active','true');else document.documentElement.removeAttribute('data-onsori-active');
    const bounds=pictureBounds(),responsiveScale=Math.min(1.4,Math.max(.55,bounds.width/700)),editable=Boolean(settings.editMode&&active&&!captureActive&&!orphaned);
    for(const box of boxes()){box.style.maxWidth=`${bounds.width*.94}px`;box.classList.toggle('editable',editable);}
    editor?.sync();
    // "♬♬" only after this viewing has shown the run's description in full.
    const heads=musicContinuations(doc);if(musicShown.video!==videoId)musicShown={video:videoId,runs:new Set(),full:new Set()};
    const continued=new Set(cues.filter(c=>heads.has(c)&&musicShown.runs.has(heads.get(c).id)&&!musicShown.full.has(c.id)));
    for(const c of cues)if(c.kind==='music'&&!continued.has(c)){musicShown.full.add(c.id);musicShown.runs.add((heads.get(c)||c).id);}
    if(hideContinuingMusic(settings.infoLevel))cues=cues.filter(c=>!continued.has(c));
    const detached=settings.soundPositionY!=null,mainCues=detached?cues.filter(c=>c.kind==='speech'):cues,soundCues=detached?cues.filter(c=>c.kind!=='speech'):[];
    const signature=cues.map(c=>`${c.id}:${c.kind}:${c.text}:${c.details||''}:${c.scale}:${c.review_required}:${continued.has(c)}`).join('|')+`|${detached}`+JSON.stringify({...settings,positionX:0,positionY:0,soundPositionX:0,soundPositionY:0})+fontEpoch;
    if(signature!==lastSignature){lastSignature=signature;buildRows(captionBox,mainCues,settings.infoLevel,continued);buildRows(soundBox,soundCues,settings.infoLevel,continued);}
    const context=loudnessContext(doc);
    updateCaptionSizes(captionBox,mainCues,settings,video?.currentTime,responsiveScale,bounds.height*.70,bounds.width,context);
    updateCaptionSizes(soundBox,soundCues,settings,video?.currentTime,responsiveScale,bounds.height*.70,bounds.width,context);
    const controlTop=controlBarTop();
    // The dialogue row stays on positionY; with dialogue on but silent, music and effect rows keep
    // the empty dialogue slot free under them instead of dropping into it.
    const mainRect=captionBox.getBoundingClientRect(),bottomRow=[...captionBox.children].filter(row=>row.classList.contains('cue')).at(-1);
    const emptySlot=Boolean(bottomRow&&!detached&&settings.showSpeech&&!mainCues.some(c=>c.kind==='speech')&&doc?.cues.some(c=>c.kind==='speech'));
    const basePlacement=captionPosition(settings,bounds,{width:mainRect.width,height:mainRect.height,anchor:bottomRow?rowAnchor(bottomRow)+(emptySlot?bottomRow.offsetHeight+6:0):undefined});
    const placement=drag?.moved&&drag.target==='main'?basePlacement:avoidControlBar(basePlacement,mainRect.height,bounds,controlTop);
    captionBox.style.left=`${placement.left}px`;captionBox.style.top=`${placement.top}px`;
    if(detached){const rect=soundBox.getBoundingClientRect(),baseSpot=captionPosition({...settings,positionX:settings.soundPositionX,positionY:settings.soundPositionY},bounds,{width:rect.width,height:rect.height,anchor:rowAnchor([...soundBox.children].at(-1))});const spot=drag?.moved&&drag.target==='sound'?baseSpot:avoidControlBar(baseSpot,rect.height,bounds,controlTop);soundBox.style.left=`${spot.left}px`;soundBox.style.top=`${spot.top}px`;}
  }
  function frame(){render();if(video&&!video.paused&&!video.ended)raf=requestAnimationFrame(frame);else raf=0;}
  function automation(){
    if(orphaned)return;
    if(captureActive){const snap=snapshot();references.observe(snap,nativeCaptionText(video?.closest('#movie_player,.html5-video-player')));if(captureFrames)screenFrames.observe(video,snap);}
    if(!settings.autoAnalyze||!settings.enabled||!video||!Number.isFinite(video.duration)||isAd()||document.visibilityState==='hidden'||Date.now()-autoRequestedAt<5000)return;
    autoRequestedAt=Date.now();safeSend({type:'AUTO_START'});
  }
  function update(){automation();render();if(video&&!video.paused&&!raf)raf=requestAnimationFrame(frame);}
  function interrupted(event){if(captureActive){captureActive=false;safeSend({type:'CAPTURE_INTERRUPTED',reason:{pause:'영상이 일시정지되었습니다.',seeking:'영상 재생 위치가 변경되었습니다.',ratechange:'영상 재생 속도가 변경되었습니다.',ended:'영상 재생이 끝났습니다.',emptied:'영상 소스가 바뀌었습니다.',waiting:'영상 버퍼링으로 녹음을 마칩니다. 재생이 이어진 뒤 다음 구간을 만들 수 있습니다.'}[event.type]||'영상 재생 상태가 변경되었습니다.'});}update();}
  const normalEvents=['timeupdate','play','seeked','loadedmetadata','resize'];const stopEvents=['pause','seeking','ended','emptied','waiting'];
  function rateChange(event){if(video?.playbackRate!==1)interrupted(event);else update();}
  function attach(next){if(video===next)return;if(video){normalEvents.forEach(e=>video.removeEventListener(e,update));stopEvents.forEach(e=>video.removeEventListener(e,interrupted));video.removeEventListener('ratechange',rateChange);}if(captureActive)interrupted({type:'emptied'});cancelAnimationFrame(raf);raf=0;stopPlayerObserver();video=next;host?.remove();host=null;captionBox=null;soundBox=null;toastBox=null;if(video){normalEvents.forEach(e=>video.addEventListener(e,update));stopEvents.forEach(e=>video.addEventListener(e,interrupted));video.addEventListener('ratechange',rateChange);const player=video.closest('#movie_player,.html5-video-player')||video.parentElement;if(player)createOverlay(player);}lastSignature='';update();}
  function inspect(){if(orphaned)return;if(!connected()){disconnect();return;}const nextId=youtubeId(location.href);if(nextId!==videoId){safeSend({type:'VIDEO_NAVIGATED',videoId:nextId});if(captureActive)interrupted({type:'emptied'});videoId=nextId;doc=null;lastSignature='';load(videoId).catch(()=>{});}const videos=[...document.querySelectorAll('video')];const next=videos.find(v=>!v.paused&&v.getBoundingClientRect().width>0)||videos.find(v=>v.getBoundingClientRect().width>0)||null;attach(next);if(video&&host&&!host.isConnected){createOverlay(video.closest('#movie_player,.html5-video-player')||video.parentElement);}if(captureActive&&isAd())interrupted({type:'emptied'});panel.sync(videoId);automation();render();renderStatus();}
  chrome.runtime.onMessage.addListener((message,sender,reply)=>{if(message.type==='VIDEO_STATE'){inspect();reply(snapshot());}else if(message.type==='PREPARE_CAPTURE'){preparePlayback(message).then(reply,e=>reply({error:e.message}));return true;}else if(message.type==='VIDEO_SEEK'){(async()=>{inspect();if(!video||videoId!==message.videoId||isAd())throw new Error('분석한 영상의 광고가 끝난 뒤 다시 보기 해 주세요.');if(!Number.isFinite(message.time)||message.time<0)throw new Error('재생 위치가 올바르지 않습니다.');video.currentTime=message.time;await video.play();return {ok:true};})().then(reply,e=>reply({ok:false,error:e.message}));return true;}else if(message.type==='OPERATION_UPDATED'){operation=message.operation;render();renderStatus();reply({ok:true});}else if(message.type==='DOCUMENT_UPDATED'){load(videoId).catch(()=>{});reply({ok:true});}else if(message.type==='NATIVE_CAPTIONS'){const evidence={references:references.snapshot(),frames:screenFrames.snapshot()};references.reset(videoId);screenFrames.reset(videoId);reply(evidence);}else if(message.type==='CAPTURE_CLEAR'){captureActive=false;captureFrames=false;references.reset(videoId);screenFrames.reset(videoId);reply({ok:true});}else if(message.type==='CAPTURE_ACTIVE'){captureActive=message.active===true;captureFrames=message.captureFrames===true;if(captureActive){references.reset(videoId);screenFrames.reset(videoId);}reply({ok:true});}});
  chrome.storage.onChanged.addListener((changes,area)=>{if(area!=='local')return;if(changes.settings){settings=normalizeSettings(changes.settings.newValue);syncFont();lastSignature='';update();}if(videoId&&changes[captionKey(videoId)])load(videoId).catch(()=>{});if(videoId&&changes[editKey(videoId)]){edits=changes[editKey(videoId)].newValue||null;lastSignature='';render();}if(changes.operation){operation=changes.operation.newValue||{phase:'idle'};render();renderStatus();}});
  document.addEventListener('yt-navigate-finish',inspect);document.addEventListener('fullscreenchange',()=>{lastSignature='';inspect();});let inspectTimer;pageObserver=new MutationObserver(()=>{if(!inspectTimer)inspectTimer=setTimeout(()=>{inspectTimer=null;inspect();},180);});pageObserver.observe(document.documentElement,{childList:true,subtree:true});inspectInterval=setInterval(inspect,1000);let scrollFrame=0;addEventListener('scroll',()=>{if(!scrollFrame&&!raf)scrollFrame=requestAnimationFrame(()=>{scrollFrame=0;render();});},{passive:true});inspect();load(videoId).catch(()=>{});
})();

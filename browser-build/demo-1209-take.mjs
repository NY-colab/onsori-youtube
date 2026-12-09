// 12/9 showcase demo take: Chrome Web Store page, then the 14F video with imported reviewed captions,
// driving the OnSori panel with trusted mouse/keyboard input and showing a feature label per step.
// Usage: node demo-1209-take.mjs <reviewed.json> <out-dir> <dry|rec>
import {launch, readyVideo, mouse, sleep, VID, STORE} from './demo-1209-common.mjs';
import {spawn} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
const [json, out, mode] = process.argv.slice(2);
const dry = mode !== 'rec';
const log = [];
const shots = async (page, name) => { if (dry) await page.screenshot({path: join(out, `dry-${name}.png`)}); };

const {ctx} = await launch({kiosk: true});
// ---- preparation (not recorded) ----
const yt = await ctx.newPage();
await yt.goto(`https://www.youtube.com/watch?v=${VID}`, {waitUntil: 'domcontentloaded'}); await readyVideo(yt);
await yt.locator('#importFile').waitFor({state: 'attached', timeout: 30000}); await sleep(1500);
await yt.locator('#importFile').setInputFiles(json); await sleep(2500);
await yt.reload({waitUntil: 'domcontentloaded'}); await readyVideo(yt); await sleep(3000);
await yt.evaluate(() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 0; window.scrollTo(0, 0); });
const prep = {status: await yt.locator('#documentStatus').textContent().catch(() => null),
  correction: await yt.locator('onsori-panel').evaluate(p => (p.shadowRoot.textContent.match(/켜짐 · [^.]*\./) || [''])[0]).catch(() => null)};
console.log('prep', JSON.stringify(prep));

const st = await ctx.newPage();
await st.goto(STORE, {waitUntil: 'domcontentloaded'}); await sleep(4000);
await st.getByRole('button', {name: 'Chrome 사용 안함'}).click({timeout: 5000}).catch(() => {});
await st.evaluate(() => { for (const el of document.querySelectorAll('section,div,aside')) { const t = el.textContent || '';
  if (t.includes('Chrome으로 전환하여') && t.length < 120) { el.style.display = 'none'; break; } } window.scrollTo(0, 0); });
await sleep(1000); await st.bringToFront(); await sleep(1500);

// ---- recorder ----
let rec = null;
if (!dry) {
  rec = spawn('py', ['-3', join(out, '..', 'rec_av.py'), join(out, 'take')], {stdio: ['pipe', 'pipe', 'inherit']});
  await new Promise(r => rec.stdout.on('data', d => { if (String(d).includes('recording')) r(); }));
  await sleep(1500);
}
const label = async (page, title, desc = '') => {
  log.push({t: Date.now(), title, vt: await yt.evaluate(() => document.querySelector('video').currentTime).catch(() => null)});
  await page.evaluate(([a, b]) => window.__demoLabel(a, b), [title, desc]);
};
const T0 = Date.now(); log.push({t: T0, title: 'start'});

// ① install
const ms = mouse(st); ms.set(900, 640);
await st.mouse.move(900, 640); await sleep(800);
await label(st, '① 설치', 'Chrome 웹스토어에서 ‘온소리 자막 in YouTube’를 찾아 ‘Chrome에 추가’를 누르면 설치가 끝납니다.');
await sleep(1200);
await ms.to(st.getByRole('button', {name: 'Chrome에 추가'}).first(), 900); await sleep(3600); await shots(st, '1-store');

// ② open video
await yt.bringToFront(); const m = mouse(yt); m.set(1100, 500); await yt.mouse.move(1100, 500); await sleep(400);
await label(yt, '② 영상 열기', 'YouTube 영상을 열면 영상 옆에 온소리 조작 창이 나옵니다.');
await m.to(yt.locator('onsori-panel #documentStatus'), 900); await sleep(3500); await shots(yt, '2-open');

// ③ make captions (hover only) and watch the pre-analysed captions
await label(yt, '③ 자막 만들기', '‘영상 전체 자막 만들기’를 누르면 영상을 1분씩 분석해 끝난 구간부터 자막을 띄웁니다.');
await m.to(yt.locator('#capture'), 800); await sleep(4200); await shots(yt, '3-capture');
await label(yt, '③ 미리 분석해 둔 자막으로 재생', '♬ 음악 · ♪ 효과음 · 맨 아래 줄은 대사입니다. 크게 말하면 대사 글자가 커집니다.');
await m.click(yt.locator('.ytp-play-button'), 900);
await m.glide(1206, 820, 700); await sleep(17000); await shots(yt, '3-play');

// ④ presets
const preset = name => yt.locator('onsori-panel button', {hasText: name}).first();
// New tabbed panel (after 0.4.7) or the older folding sections: open whichever this build has.
const openSection = async (id, oldSummary) => { const t = yt.locator(`onsori-panel #tab-${id}`);
  if (await t.count()) { await m.click(t); return; }
  if (oldSummary) await m.click(yt.locator('onsori-panel summary', {hasText: oldSummary}).first()); };
await label(yt, '④ 추천 설정 · 대사 중심', '음악은 끄고 대사와 효과음 이름만 간결하게 보여 줍니다.');
await openSection('display'); await sleep(900);
await m.click(preset('대사 중심')); await sleep(6500); await shots(yt, '4-speech');
await label(yt, '④ 추천 설정 · 소리 포함', '대사, 효과음, 음악 설명을 모두 보여 줍니다.');
await m.click(preset('소리 포함')); await sleep(6500); await shots(yt, '4-all');
await label(yt, '④ 추천 설정 · 화면에 자막 있는 영상', '영상에 대사 자막이 새겨져 있으면 대사는 빼고 효과음과 음악만 띄웁니다.');
await m.click(preset(/화면 자막 영상|화면에 자막 있는 영상/)); await sleep(7000); await shots(yt, '4-screen');

// ⑤ full screen shortcuts
await label(yt, '⑤ 전체화면 단축키', 'Alt+1 대사 · Alt+2 효과음 · Alt+3 음악 자막을 켜고 끕니다.');
await m.glide(600, 400, 700); await sleep(300);
await m.click(yt.locator('.ytp-fullscreen-button'), 700); await sleep(1500);
await m.glide(1500, 300, 500); await sleep(2500); await shots(yt, '5-fs');
await label(yt, '⑤ Alt+3 · 음악 자막 끄기', 'Alt+3을 누르면 음악 자막이 사라집니다.');
await yt.keyboard.press('Alt+3'); await sleep(4000); await shots(yt, '5-off');
await label(yt, '⑤ Alt+3 · 음악 자막 다시 켜기', '한 번 더 누르면 다시 나옵니다. 전체화면에서도 그대로 됩니다.');
await yt.keyboard.press('Alt+3'); await sleep(4000); await shots(yt, '5-on');
await m.glide(1200, 800, 500); await sleep(500);
await m.click(yt.locator('.ytp-fullscreen-button'), 700); await sleep(2000);

// ⑥ move captions that cover the picture
await label(yt, '⑥ 자막 옮기기', '영상 속 글자나 장면을 가리는 자막은 마우스로 끌어 옮깁니다.');
await m.click(preset('소리 포함')); await sleep(2500);
await m.click(yt.locator('.ytp-play-button'), 800); await sleep(800);
const vbox = await yt.locator('video').boundingBox();
await m.drag(yt.locator('onsori-captions .cue.speech').first(), vbox.x + vbox.width * 0.5, vbox.y + vbox.height * 0.2, 1300); await sleep(2200); await shots(yt, '6-speech');
await label(yt, '⑥ 음악 줄만 따로 옮기기', '음악 줄만 끌어 옮기면 대사는 원래 자리에 남습니다.');
await m.drag(yt.locator('onsori-captions .cue.music').first(), vbox.x + vbox.width * 0.78, vbox.y + vbox.height * 0.08, 1200); await sleep(2200); await shots(yt, '6-music');
await m.click(yt.locator('.ytp-play-button'), 800); await m.glide(1206, 820, 600); await sleep(5000);

// ⑦ information depth
await label(yt, '⑦ 정보의 깊이', '‘자세하게’를 고르면 효과음과 음악 설명이 길어집니다.');
await openSection('display', '크기 · 위치 · 파일'); await sleep(900);
await m.click(yt.locator('#infoLevel'), 800); await sleep(900);
await yt.keyboard.press('ArrowDown'); await sleep(500); await yt.keyboard.press('Enter'); await sleep(7500); await shots(yt, '7-rich');

// ⑧ text size
await label(yt, '⑧ 글자 크기', '기본 글자 크기 막대로 자막을 키웁니다. 단축키 Alt+↑/↓로도 바꿉니다.');
const size = yt.locator('#baseSize'); const sb = await size.boundingBox();
const [mn, mx, val] = await size.evaluate(i => [Number(i.min), Number(i.max), Number(i.value)]);
const frac = Math.min(0.95, (val + 6 - mn) / (mx - mn));
await m.to(size, 800); await sleep(300); await m.glide(sb.x + sb.width * frac, sb.y + sb.height / 2, 500);
await yt.mouse.down(); await sleep(120); await yt.mouse.up(); await sleep(6000); await shots(yt, '8-size');

// ⑨ caption design
await label(yt, '⑨ 자막 디자인', '테마를 고르면 글꼴, 색, 배경이 한 번에 바뀝니다.');
await openSection('design', '자막 디자인'); await sleep(900);
await m.click(yt.locator('#theme-broadcast')); await sleep(3800); await shots(yt, '9-broadcast');
await m.click(yt.locator('#theme-contrast')); await sleep(3800); await shots(yt, '9-contrast');
await m.click(yt.locator('#theme-onsori')); await sleep(2500);

// end
await label(yt, '설치 · Chrome 웹스토어 ‘온소리 자막 in YouTube’', '소개 페이지 onsori-sorimoi.vercel.app에 설치 링크가 있습니다.');
await m.glide(1206, 820, 600); await sleep(5000);
await yt.evaluate(() => document.querySelector('video').pause()); await sleep(1500);
log.push({t: Date.now(), title: 'end'});

if (rec) { rec.stdin.write('stop\n'); await new Promise(r => rec.on('exit', r)); }
writeFileSync(join(out, dry ? 'dry-log.json' : 'take-log.json'), JSON.stringify({prep, log}, null, 1));
console.log('done', (Date.now() - T0) / 1000, 's');
await ctx.close();

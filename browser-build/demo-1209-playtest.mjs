// Does anonymous YouTube playback keep going for 100 s in the demo Chromium?
import {launch, readyVideo, sleep, VID} from './demo-1209-common.mjs';
const out = process.argv[2];
const {ctx} = await launch({kiosk: true});
const yt = await ctx.newPage();
await yt.goto(`https://www.youtube.com/watch?v=${VID}`, {waitUntil: 'domcontentloaded'}); await readyVideo(yt);
console.log('webdriver', await yt.evaluate(() => navigator.webdriver));
await yt.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 0; v.play(); });
for (let i = 0; i < 25; i++) {
  await sleep(4000);
  const s = await yt.evaluate(() => { const v = document.querySelector('video'); const e = document.querySelector('.ytp-error');
    return {t: v.currentTime.toFixed(1), paused: v.paused, err: e && getComputedStyle(e).display !== 'none' ? e.textContent.trim().slice(0, 80) : null,
      promo: [...document.querySelectorAll('ytd-mealbar-promo-renderer, ytd-popup-container tp-yt-paper-dialog, yt-mealbar-promo-renderer')].filter(x => x.offsetParent).map(x => x.tagName + ':' + x.textContent.trim().slice(0, 60))}; });
  console.log(i, JSON.stringify(s));
  if (s.err) { await yt.screenshot({path: out + '/playtest-err.png'}); break; }
}
await yt.screenshot({path: out + '/playtest-end.png'});
await ctx.close();

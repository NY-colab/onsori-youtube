// Shared setup for the 12/9 showcase demo recording: Chromium with the unpacked extension,
// a visible fake cursor driven by real (trusted) Playwright mouse events, and helpers.
import {chromium} from 'playwright';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const VID = '87w5P7QW2vM';
export const STORE = 'https://chromewebstore.google.com/detail/faoookmndmicfapakdnelnepfdcphgkp';
export const ext = process.env.ONSORI_EXT || fileURLToPath(new URL('../extension', import.meta.url));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

const CURSOR = `(() => {
  if (window.__demoCursor) return; window.__demoCursor = true;
  const make = () => {
    const c = document.createElement('div'); c.id = '__demo_cursor';
    c.style.cssText = 'position:fixed;left:0;top:0;width:34px;height:34px;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px);will-change:transform';
    const ring = document.createElement('div'); ring.className = 'ring';
    ring.style.cssText = 'position:absolute;left:-17px;top:-17px;width:34px;height:34px;border-radius:50%;border:3px solid #ff8a1f;opacity:0;transform:scale(.4);transition:transform .35s cubic-bezier(.23,1,.32,1),opacity .35s';
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', '30'); svg.setAttribute('height', '36'); svg.setAttribute('viewBox', '0 0 20 24');
    svg.style.cssText = 'position:absolute;left:-2px;top:-1px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.55));transition:transform .12s';
    const path = document.createElementNS(NS, 'path'); path.setAttribute('d', 'M1.5 1.5v18.2l4.6-4.4 2.9 6.6 3.1-1.4-2.9-6.5h6.4z');
    path.setAttribute('fill', '#fff'); path.setAttribute('stroke', '#111'); path.setAttribute('stroke-width', '1.4'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path); c.append(ring, svg);
    return c;
  };
  let c = null, x = -200, y = -200;
  const host = () => document.fullscreenElement || document.body || document.documentElement;
  const mount = () => { if (!c) c = make(); const h = host(); if (h && c.parentNode !== h) h.appendChild(c); };
  const place = () => { if (c) c.style.transform = 'translate(' + x + 'px,' + y + 'px)'; };
  addEventListener('mousemove', e => { x = e.clientX; y = e.clientY; mount(); place(); }, true);
  addEventListener('mousedown', e => { mount(); const r = c.querySelector('.ring'), s = c.querySelector('svg');
    s.style.transform = 'scale(.85)'; r.style.transition = 'none'; r.style.opacity = '1'; r.style.transform = 'scale(.4)';
    requestAnimationFrame(() => { r.style.transition = 'transform .45s cubic-bezier(.23,1,.32,1),opacity .45s'; r.style.transform = 'scale(1.6)'; r.style.opacity = '0'; }); }, true);
  addEventListener('mouseup', () => { if (c) c.querySelector('svg').style.transform = 'scale(1)'; }, true);
  // Feature label card: bottom-left under the video, top-left in full screen.
  let L = null;
  const mountLabel = () => { if (!L) return; const h = host(); if (h && L.parentNode !== h) h.appendChild(L);
    const fs = !!document.fullscreenElement; L.style.top = fs ? '28px' : 'auto'; L.style.bottom = fs ? 'auto' : '30px'; L.style.left = fs ? '32px' : '22px'; };
  window.__demoLabel = (title, desc) => {
    if (!L) { L = document.createElement('div'); L.id = '__demo_label';
      L.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;max-width:1120px;padding:16px 28px 18px 24px;border-radius:14px;background:rgba(14,18,24,.93);border-left:7px solid #a2efcd;color:#fff;font-family:"Malgun Gothic","Noto Sans KR",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);word-break:keep-all;transition:opacity .28s cubic-bezier(.23,1,.32,1),transform .28s cubic-bezier(.23,1,.32,1);opacity:0;transform:translateY(8px)'; }
    mountLabel();
    if (!title) { L.style.opacity = '0'; L.style.transform = 'translateY(8px)'; return; }
    const show = () => { L.replaceChildren(); const a = document.createElement('div'); a.style.cssText = 'font-size:28px;font-weight:700;line-height:1.3;color:#a2efcd'; a.textContent = title; L.appendChild(a);
      if (desc) { const b = document.createElement('div'); b.style.cssText = 'margin-top:6px;font-size:21px;line-height:1.45;font-weight:500'; b.textContent = desc; L.appendChild(b); }
      requestAnimationFrame(() => { L.style.opacity = '1'; L.style.transform = 'translateY(0)'; }); };
    if (L.style.opacity === '1') { L.style.opacity = '0'; L.style.transform = 'translateY(8px)'; setTimeout(show, 260); } else show();
  };
  document.addEventListener('fullscreenchange', () => { mount(); place(); mountLabel(); }, true);
  addEventListener('DOMContentLoaded', mount);
})();`;

export async function launch({kiosk = true, width = 1707, height = 1067} = {}) {
  const args = [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    '--autoplay-policy=no-user-gesture-required', '--hide-crash-restore-bubble', '--no-first-run',
    '--disable-features=Translate,MediaRouter', '--lang=ko-KR', '--force-device-scale-factor=1.5'];
  if (kiosk) args.push('--kiosk'); else args.push('--window-position=0,0', `--window-size=${width},${height}`);
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'onsori-demo-')), {
    headless: false, executablePath: process.env.ONSORI_CHROMIUM_PATH || undefined, viewport: null, locale: 'ko-KR',
    ignoreDefaultArgs: ['--enable-automation', '--mute-audio'], args});
  await ctx.addInitScript(CURSOR);
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const id = new URL(sw.url()).host;
  const extPage = await ctx.newPage(); await extPage.goto(`chrome-extension://${id}/help.html`);
  const store = v => extPage.evaluate(x => chrome.storage.local.set(x), v);
  await store({localConsent: {enabled: true, version: 2, enabledAt: Date.now()}, cloudConsent: {choice: 'granted', version: 2, at: Date.now()},
    settings: {autoAnalyze: false, enabled: true}});
  return {ctx, extPage, store, id};
}

export async function readyVideo(page) {
  const end = Date.now() + 240000;
  while (Date.now() < end) {
    const s = await page.evaluate(() => { const v = document.querySelector('video'); const ad = !!document.querySelector('.ad-showing');
      if (v && v.paused) v.play().catch(() => {});
      return {ok: !!v && Number.isFinite(v.duration) && v.duration > 5 && !ad, ad, t: v && v.currentTime, paused: v && v.paused}; }).catch(() => ({}));
    if (s.ok) return;
    const skip = page.locator('.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button').first();
    if (await skip.isVisible().catch(() => false)) await skip.click().catch(() => {});
    console.log('waiting video', JSON.stringify(s));
    await sleep(2000);
  }
  throw new Error('video not ready');
}

// Eased mouse glide with a slight arc, using trusted Playwright mouse events.
export function mouse(page) {
  let cx = 900, cy = 600;
  const glide = async (x, y, ms = 700) => {
    const n = Math.max(8, Math.round(ms / 16)); const sx = cx, sy = cy; const dx = x - sx, dy = y - sy;
    const len = Math.hypot(dx, dy) || 1; const bend = Math.min(60, len * 0.12);
    for (let i = 1; i <= n; i++) { const t = i / n; const e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const arc = Math.sin(Math.PI * e) * bend; const px = sx + dx * e - dy / len * arc, py = sy + dy * e + dx / len * arc;
      await page.mouse.move(px, py); await sleep(ms / n * 0.6); }
    cx = x; cy = y;
  };
  const center = async loc => {
    // Scroll only the nearest scrollable box (the panel body), never the YouTube page itself.
    const moved = await loc.evaluate(el => {
      let s = el.parentNode; while (s) { if (s instanceof Element) { const cs = getComputedStyle(s); if (/(auto|scroll)/.test(cs.overflowY) && s.scrollHeight > s.clientHeight + 2) break; }
        s = s.parentNode || s.host; }
      if (!s || s === document.documentElement || s === document.body) return false;
      const r = el.getBoundingClientRect(), b = s.getBoundingClientRect();
      if (r.top >= b.top + 10 && r.bottom <= b.bottom - 10) return false;
      s.scrollBy({top: (r.top + r.height / 2) - (b.top + b.height / 2), behavior: 'smooth'}); return true; }).catch(() => false);
    if (moved) await sleep(900);
    const b = await loc.boundingBox(); if (!b) throw new Error('no box: ' + loc); return [b.x + b.width / 2, b.y + b.height / 2]; };
  return {
    glide,
    async to(loc, ms) { const [x, y] = await center(loc); await glide(x, y, ms); },
    async click(loc, ms = 700) { const [x, y] = await center(loc); await glide(x, y, ms); await sleep(180); await page.mouse.down(); await sleep(110); await page.mouse.up(); await sleep(200); },
    async drag(loc, x2, y2, ms = 1200) { const [x, y] = await center(loc); await glide(x, y, 700); await sleep(200); await page.mouse.down(); await sleep(150); await glide(x2, y2, ms); await sleep(150); await page.mouse.up(); },
    set(x, y) { cx = x; cy = y; },
  };
}

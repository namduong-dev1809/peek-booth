// Record LIVE scenes: Xvfb + google-chrome --kiosk + ffmpeg x11grab, driven over CDP with Playwright.
// Usage: node record.mjs [scene-id ...]   (needs rec/words-<id>.json from voice.py)
// Output: rec/scene-<id>.mp4 + rec/events-<id>.json {lag, length, width, height, events:[{t, type: rects|click|step, ...}]}
//   t = seconds from the first narration word; lag = seconds of video before t=0 (Remotion trims them).
// Steps (setup runs before recording starts, steps while recording). Any step may carry "at":"word[#k]" = wait until 0.4 s before the voice says it.
//   {do:"run", fn} calls export fn(page, step) from steps.mjs.
//   {do:"goto", url?}  {do:"click", sel}  {do:"type", sel, text}  {do:"waitFor", sel, ms?}  {do:"wait", ms}
// Scene "rects": {name: css selector}; screen-pixel rects are logged after every step so Remotion can frame/zoom them.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = new URL('./', import.meta.url).pathname;
const REC = `${HERE}rec/`;
const cfg = JSON.parse(readFileSync(`${HERE}video.config.json`, 'utf8'));
const [W, H] = cfg.size, VW = cfg.site.viewportWidth ?? 1280, DSF = W / VW, DISPLAY = cfg.display ?? ':97', PORT = cfg.cdpPort ?? 9233, TAIL = cfg.tail ?? 0.6;
const SITE = /^https?:|^file:/.test(cfg.site.url) ? cfg.site.url : pathToFileURL(HERE + cfg.site.url).href;
const sleep = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(REC, { recursive: true });

const profile = mkdtempSync(`${tmpdir()}/rec-kiosk-`);
const xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', `${W}x${H}x24`, '-nolisten', 'tcp'], { stdio: 'ignore' });
let chrome = null, ff = null;
let cleaned = false;
const cleanup = () => {
  if (cleaned) return; cleaned = true;
  ff?.kill(); chrome?.kill(); xvfb.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
};
process.on('exit', cleanup);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { cleanup(); process.exit(130); });

try {
  await sleep(800);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'WAYLAND_DISPLAY'));
  chrome = spawn('google-chrome', ['--ozone-platform=x11', '--kiosk', '--hide-scrollbars', `--window-size=${Math.round(W / DSF)},${Math.round(H / DSF)}`, '--window-position=0,0',
    `--force-device-scale-factor=${DSF}`, `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-infobars', '--hide-crash-restore-bubble', '--password-store=basic', '--disable-features=Translate', 'about:blank'], { stdio: 'ignore', env: { ...env, DISPLAY } });
  let browser;
  for (let i = 0; i < 50 && !browser; i++) { await sleep(200); browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null); }
  if (!browser) throw new Error('could not connect to Chrome over CDP');
  const ctx = browser.contexts()[0];
  const page = ctx.pages()[0] ?? await ctx.newPage();
  await ctx.addInitScript(() => addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '::-webkit-scrollbar{display:none}'; document.head.append(s); }));

  let t0 = 0, words = [], events = [], scene = null, recording = false;
  const now = () => (Date.now() - t0) / 1000;
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const wordT = spec => {
    const [w, k = 0] = spec.split('#');
    const hit = words.filter(x => norm(x.w) === norm(w))[+k];
    if (!hit) throw new Error(`scene ${scene.id}: word "${spec}" not in narration`);
    return hit.t;
  };
  const snap = async () => {
    const rects = {};
    for (const [name, sel] of Object.entries(scene.rects ?? {})) {
      const b = await page.locator(sel).first().boundingBox().catch(() => null);
      if (b) rects[name] = [b.x, b.y, b.width, b.height].map(v => Math.round(v * DSF));
    }
    if (recording) events.push({ t: now(), type: 'rects', rects });
  };
  const act = async s => {
    if (s.at && recording) { const d = (wordT(s.at) - 0.4) * 1000 - (Date.now() - t0); if (d > 0) await sleep(d); }
    const to = { timeout: s.ms ?? 15000 };
    if (s.do === 'goto') { const u = new URL(s.url ?? '', SITE); u.searchParams.set('v', Date.now()); await page.goto(u.href); } // ?v= defeats caches
    else if (s.do === 'click') { if (recording) events.push({ t: now(), type: 'click', sel: s.sel }); await page.click(s.sel, to); }
    else if (s.do === 'type') await page.fill(s.sel, s.text, to);
    else if (s.do === 'waitFor') await page.waitForSelector(s.sel, to);
    else if (s.do === 'wait') await sleep(s.ms);
    else if (s.do === 'run') await (await import(`${HERE}steps.mjs`))[s.fn](page, s); // project-specific scripted input
    else throw new Error(`unknown step ${JSON.stringify(s)}`);
    if (recording) events.push({ t: now(), type: 'step', do: s.do, sel: s.sel });
    await snap();
  };

  for (const sc of cfg.scenes) {
    const want = process.argv.slice(2);
    if (sc.type !== 'LIVE' || (want.length && !want.includes(sc.id))) continue;
    scene = sc; recording = false; events = [];
    words = JSON.parse(readFileSync(`${REC}words-${sc.id}.json`, 'utf8'));
    const length = words.at(-1).t + words.at(-1).d + (sc.tail ?? TAIL);
    for (const s of sc.setup ?? []) await act(s);
    await sleep(300);
    ff = spawn('ffmpeg', ['-hide_banner', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${W}x${H}`, '-framerate', '30', '-i', DISPLAY,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', `${REC}scene-${sc.id}.mp4`], { stdio: ['pipe', 'ignore', 'pipe'] });
    let log = '';
    ff.stderr.on('data', d => { log += d; });
    let start; // ffmpeg reports the wallclock time of the first captured frame as the input's "start"
    for (let i = 0; i < 100 && !start; i++) { await sleep(20); start = +(log.match(/start: (\d+\.\d+)/) || [])[1]; }
    if (!start) throw new Error(`scene ${sc.id}: ffmpeg did not start\n${log}`);
    t0 = Date.now(); recording = true;
    const lag = t0 / 1000 - start;
    await snap();
    for (const s of sc.steps ?? []) await act(s);
    const left = length * 1000 - (Date.now() - t0);
    if (left > 0) await sleep(left);
    recording = false;
    ff.stdin.end('q');
    await new Promise(r => ff.on('close', r));
    ff = null;
    events.forEach(e => { e.t = +e.t.toFixed(3); });
    writeFileSync(`${REC}events-${sc.id}.json`, JSON.stringify({ lag: +lag.toFixed(3), length: +length.toFixed(3), width: W, height: H, events }));
    console.log(`scene ${sc.id}: ${length.toFixed(1)}s, lag ${lag.toFixed(2)}s, ${events.length} events`);
  }
  await browser.close().catch(() => {});
} finally {
  cleanup();
}

// Booth soak: the real game page runs N back-to-back sessions in real Chrome (headful, Xvfb),
// unattended like a booth. Odd runs: player types initials. Even runs: player walks away and the
// idle timer auto-saves "FAN" and resets. Logs frame timing, JS heap and board rows per session
// to qa/out/booth-soak.json. Usage: DISPLAY=:94 N=25 node qa/booth-soak.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const URL0 = process.env.URL || 'http://localhost:8795/';
const N = Number(process.env.N || 25);
fs.mkdirSync('qa/out', { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: false,
  args: ['--window-size=1920,1080', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
const errors = [];
const game = await ctx.newPage();
game.on('pageerror', e => errors.push('game: ' + e.message));
game.on('console', m => m.type() === 'error' && errors.push('game console: ' + m.text()));
// frame-interval recorder, reset per session
await game.addInitScript(() => {
  window.__dts = []; let last = 0;
  const loop = t => { if (last) window.__dts.push(t - last); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
});
const board = await ctx.newPage();
board.on('pageerror', e => errors.push('board: ' + e.message));
await board.goto(URL0 + 'board.html');
await game.goto(URL0 + '?nosw');
await game.bringToFront();
const eng = await import('../web/src/engine.js');
const W = 1920, H = 1080;
const key = k => { const i = k === 'OK' ? 27 : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ<'.indexOf(k); return [560 + (i % 9) * 86 + 37, 640 + Math.floor(i / 9) * 76 + 32]; };
const rand = (a, z) => a + Math.random() * (z - a);
const q = (arr, p) => { const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const log = [];
const t0all = Date.now();
for (let i = 1; i <= N; i++) {
  await game.waitForFunction(() => window.__peek.state === 'attract', null, { timeout: 60000 });
  const heap = await game.evaluate(() => { window.gc?.(); return performance.memory.usedJSHeapSize; });
  await game.evaluate(() => { window.__dts = []; });
  await game.mouse.click(W / 2, H / 2);
  await game.waitForFunction(() => window.__peek.state === 'play', null, { timeout: 6000 });
  const { events, t0 } = await game.evaluate(() => ({ events: window.__peek.session.events, t0: window.__peek.session.t0 }));
  const skill = rand(0, 1); // 0 = slow + sloppy, 1 = fast + clean
  for (const ev of [...events].sort((a, c) => a.t - c.t)) {
    const wrong = ev.kind !== 'enemy';
    if (wrong && Math.random() > 0.25 * (1 - skill)) continue;
    if (!wrong && Math.random() < 0.08 * (1 - skill)) continue; // froze, no shot
    const h = eng.headPos(ev);
    const now = await game.evaluate(() => performance.now());
    const wait = t0 + ev.t - now;
    if (wait > 120) { await game.mouse.move(h.x + rand(-60, 60), h.y + rand(-40, 40), { steps: 3 }); await game.waitForTimeout(wait - 40); }
    await game.waitForTimeout(wrong ? 170 : rand(240, 520) - skill * 120);
    const err = (1 - skill) * 40;
    await game.mouse.move(h.x + rand(-err, err), h.y + rand(-err, err));
    await game.mouse.down(); await game.mouse.up();
  }
  await game.waitForFunction(() => window.__peek.state === 'result', null, { timeout: 70000 });
  const dts = await game.evaluate(() => window.__dts);
  const score = await game.evaluate(() => window.__peek.result.stats.score);
  const walkAway = i % 2 === 0;
  if (!walkAway) {
    await game.waitForTimeout(800); // the game ignores clicks for 600 ms after the card appears (double-click guard)
    for (const k of ['B', 'O', 'T', 'OK']) { const [x, y] = key(k); await game.mouse.click(x, y); await game.waitForTimeout(120); }
    await game.waitForFunction(() => window.__peek.state === 'saved', null, { timeout: 5000 });
    await game.waitForTimeout(700);
    await game.mouse.click(W / 2, H - 60); // next player taps to return to attract
  } else {
    await game.mouse.move(5, 5); // leave the mouse; idle timer must save + reset
  }
  await game.waitForFunction(() => window.__peek.state === 'attract', null, { timeout: 40000 });
  const rows = await board.evaluate(() => Number(document.querySelector('#run-count').textContent));
  const rec = { i, walkAway, score, frames: dts.length, dtP50: +q(dts, 0.5).toFixed(2), dtP99: +q(dts, 0.99).toFixed(2), dtMax: +Math.max(...dts).toFixed(1), longFrames: dts.filter(d => d > 50).length, heapMB: +(heap / 1048576).toFixed(2), boardRows: rows };
  log.push(rec);
  console.log(JSON.stringify(rec));
  fs.writeFileSync('qa/out/booth-soak.json', JSON.stringify({ started: new Date(t0all).toISOString(), minutes: +((Date.now() - t0all) / 60000).toFixed(1), errors, sessions: log }, null, 1));
}
await board.screenshot({ path: 'qa/out/board-soak.png' });
const dbCount = await game.evaluate(async () => (await (await import('./src/store.js')).openStore()).runsForDay((d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)(new Date())).then(r => r.length));
console.log('DONE', JSON.stringify({ dbCount, errors }));
await b.close();

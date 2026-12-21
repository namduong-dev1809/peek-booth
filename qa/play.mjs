// End-to-end QA: real Chrome (headful in Xvfb), bot plays one full session, saves initials,
// checks the board window updates. Screenshots go to qa/out/.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const URL0 = process.env.URL || 'http://localhost:8795/';
fs.mkdirSync('qa/out', { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: false, args: ['--window-size=1920,1080', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
const errors = [];
const game = await ctx.newPage();
game.on('pageerror', e => errors.push('game: ' + e.message));
game.on('console', m => m.type() === 'error' && errors.push('game console: ' + m.text()));
await game.goto(URL0 + '?nosw&seed=qa1');
const board = await ctx.newPage();
board.on('pageerror', e => errors.push('board: ' + e.message));
await board.goto(URL0 + 'board.html');
await board.waitForTimeout(800);
await board.screenshot({ path: 'qa/out/board-empty.png' });
await game.bringToFront();
await game.screenshot({ path: 'qa/out/attract.png' });

const W = 1920, H = 1080; // viewport == world, scale 1
await game.mouse.click(W / 2, H / 2);
await game.waitForFunction(() => window.__peek.state === 'play', null, { timeout: 6000 });
const { events, t0 } = await game.evaluate(() => ({ events: window.__peek.session.events, t0: window.__peek.session.t0 }));
const eng = await import('../web/src/engine.js');
let wrongDone = false, shots = 0, shotMid = false;
const order = [...events].sort((a, b) => a.t - b.t);
for (const ev of order) {
  if (ev.kind !== 'enemy' && (wrongDone || ev.kind !== 'decoy')) continue;
  const h = eng.headPos(ev);
  // pre-aim: move near the head before it peeks, then click ~280 ms after the peek starts
  const now = await game.evaluate(() => performance.now());
  const wait = t0 + ev.t - now;
  if (wait > 120) { await game.mouse.move(h.x + 25, h.y + 10, { steps: 4 }); await game.waitForTimeout(wait - 40); }
  if (ev.kind === 'decoy') { wrongDone = true; await game.waitForTimeout(160); }
  else await game.waitForTimeout(280);
  await game.mouse.move(h.x, h.y);
  await game.mouse.down(); await game.mouse.up();
  shots++;
  if (!shotMid && ev.t > 42000) { shotMid = true; await game.waitForTimeout(60); await game.screenshot({ path: 'qa/out/play-phase3.png' }); }
}
await game.waitForFunction(() => window.__peek.state === 'result', null, { timeout: 70000 });
await game.screenshot({ path: 'qa/out/result.png' });
const stats = await game.evaluate(() => window.__peek.result.stats);
// initials via on-screen keyboard: Q, A, B then OK (key grid: x0=560,y0=640,w=74,h=64,gap=12,cols=9)
const key = k => { const i = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ<'.indexOf(k); const col = (k === 'OK' ? 27 : i) % 9, row = Math.floor((k === 'OK' ? 27 : i) / 9); return [560 + col * 86 + 37, 640 + row * 76 + 32]; };
await game.waitForTimeout(800); // double-click guard on the result card
for (const k of ['Q', 'A', 'B', 'OK']) { const [x, y] = key(k); await game.mouse.click(x, y); await game.waitForTimeout(150); }
await game.waitForFunction(() => window.__peek.state === 'saved', null, { timeout: 5000 });
await game.waitForTimeout(400);
await game.screenshot({ path: 'qa/out/saved.png' });
await board.bringToFront(); await board.waitForTimeout(500);
await board.screenshot({ path: 'qa/out/board-one.png' });
const boardText = await board.evaluate(() => document.body.innerText.slice(0, 400));
console.log(JSON.stringify({ shots, stats, saved: await game.evaluate(() => window.__peek.result.saved && { name: window.__peek.result.saved.name, rank: window.__peek.result.rank }), boardHasQAB: boardText.includes('QAB'), errors }, null, 1));
await b.close();

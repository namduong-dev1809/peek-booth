// Scripted input for the LIVE scenes. The game is real; only the mouse is driven by this script.
import { headPos } from '../../web/src/engine.js';

const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ<';
const key = k => { const i = k === 'OK' ? 27 : KEYS.indexOf(k); return [560 + (i % 9) * 86 + 37, 640 + Math.floor(i / 9) * 76 + 32]; };
// game canvas maps the 1920x1080 world into the canvas box (letterboxed); convert world -> page pixels
async function mapper(page, frameSel) {
  const box = await page.evaluate(sel => {
    const doc = sel ? document.querySelector(sel).contentDocument : document;
    const r = doc.getElementById('c').getBoundingClientRect();
    const off = sel ? document.querySelector(sel).getBoundingClientRect() : { left: 0, top: 0 };
    return { x: r.left + off.left, y: r.top + off.top, w: r.width, h: r.height };
  }, frameSel);
  const s = Math.min(box.w / 1920, box.h / 1080), ox = box.x + (box.w - 1920 * s) / 2, oy = box.y + (box.h - 1080 * s) / 2;
  return (x, y) => [ox + x * s, oy + y * s];
}
const peek = (page) => page.evaluate(() => { const p = window.__peek; return { state: p.state, t0: p.session?.t0, events: p.session?.events }; });

export async function start(page) {
  const to = await mapper(page);
  await page.mouse.click(...to(960, 540));
  await page.waitForFunction(() => window.__peek.state === 'play');
}

// Play until `until` ms of the session; aim like a decent player; hold fire on teammates; shoot one hologram on purpose if `blunder`.
export async function play(page, step = {}) {
  const to = await mapper(page);
  const { t0, events } = await peek(page);
  const from = step.from ?? 0, until = step.until ?? 61000;
  let blunder = step.blunder ?? false;
  for (const ev of [...events].sort((a, b) => a.t - b.t)) {
    if (ev.t < from || ev.t > until) continue;
    const shoot = ev.kind === 'enemy' || (ev.kind === 'decoy' && blunder && ev.t >= (step.blunderAfter ?? 0));
    if (!shoot) continue;
    if (ev.kind === 'decoy') blunder = false;
    const h = headPos(ev);
    const wait = t0 + ev.t - await page.evaluate(() => performance.now());
    if (wait > 150) { await page.mouse.move(...to(h.x + 30, h.y + 12), { steps: 6 }); await page.waitForTimeout(wait - 60); }
    const slow = step.sloppy ? 180 : 0, err = step.sloppy ? 22 : 0;
    await page.waitForTimeout(ev.kind === 'decoy' ? 150 : 250 + slow + Math.random() * 120);
    await page.mouse.move(...to(h.x + (Math.random() - 0.5) * err, h.y + (Math.random() - 0.5) * err), { steps: 2 });
    await page.mouse.down(); await page.mouse.up();
  }
  if (step.holdUntil) { // park the crosshair mid-screen and let the clock reach this point, so recording starts there
    await page.mouse.move(...to(960, 520), { steps: 8 });
    const left = t0 + step.holdUntil - await page.evaluate(() => performance.now());
    if (left > 0) await page.waitForTimeout(left);
  }
  if (until >= 60000) await page.waitForFunction(() => window.__peek.state === 'result', null, { timeout: 70000 });
}

export async function initials(page, step) {
  const to = await mapper(page);
  await page.waitForFunction(() => performance.now() - window.__peek.result.at > 700); // double-click guard
  for (const k of [...step.name, 'OK']) { await page.mouse.click(...to(...key(k))); await page.waitForTimeout(step.gap ?? 350); }
  await page.waitForFunction(() => window.__peek.state === 'saved');
}

export async function next(page) { // tap through the saved card back to attract
  const to = await mapper(page);
  await page.waitForTimeout(700);
  await page.mouse.click(...to(960, 1000));
  await page.waitForFunction(() => window.__peek.state === 'attract');
}

export async function operator(page) { // booth staff key: O opens the operator panel on the board
  await page.keyboard.press('o');
}

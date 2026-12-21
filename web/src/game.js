// Game page: rendering, input and the booth state machine. Rules and scoring live in engine.js.
import {
  W, H, SESSION_MS, PHASES, EDGES,
  buildSchedule, dailySeed, localDay, targetGeom, exposure, scoreRun,
} from './engine.js';
import * as store from './store.js';
import { ordered } from './csv.js';

const params = new URLSearchParams(location.search);
const IDLE_RESET_MS = 20000;
const COUNTDOWN_MS = 3000;
const RESULT_AUTO_MS = 15000;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const canvas = document.getElementById('c');
const g = canvas.getContext('2d');
if (params.has('split')) {
  document.body.classList.add('split');
  const side = document.getElementById('side'), board = document.getElementById('board');
  board.src = 'board.html';
  const fit = () => {
    const s = side.clientWidth / 1920;
    board.style.setProperty('--s', s);
    board.style.top = `${Math.max(0, (side.clientHeight - 1080 * s) / 2)}px`;
  };
  addEventListener('resize', fit); fit();
}
if ('serviceWorker' in navigator && !params.has('nosw')) navigator.serviceWorker.register('sw.js').catch(() => {}); // offline cache is a bonus, the game runs without it

// ---------- view transform: fixed 1920x1080 world, letterboxed ----------
let scale = 1, ox = 0, oy = 0;
function resize() {
  const r = canvas.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  scale = Math.min(canvas.width / W, canvas.height / H);
  ox = (canvas.width - W * scale) / 2;
  oy = (canvas.height - H * scale) / 2;
}
addEventListener('resize', resize);
resize();
const toWorld = e => {
  const r = canvas.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  return { x: ((e.clientX - r.left) * dpr - ox) / scale, y: ((e.clientY - r.top) * dpr - oy) / scale };
};

// ---------- sound: tiny synthesized blips, no audio files ----------
let audio;
function blip(freq, ms, type = 'square', vol = 0.06) {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator(), v = audio.createGain();
    o.type = type; o.frequency.value = freq;
    v.gain.setValueAtTime(vol, audio.currentTime);
    v.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + ms / 1000);
    o.connect(v).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + ms / 1000);
  } catch { /* audio is optional */ }
}
const SFX = {
  head: () => { blip(1320, 90, 'square'); blip(1980, 140, 'sine', 0.04); },
  body: () => blip(660, 90, 'square'),
  wrong: () => blip(110, 260, 'sawtooth', 0.08),
  miss: () => blip(220, 50, 'triangle', 0.03),
  tick: () => blip(880, 60, 'sine', 0.05),
  go: () => blip(1760, 180, 'sine', 0.06),
};

// ---------- state ----------
let state = 'attract';
let lastInput = performance.now();
let pointer = { x: W / 2, y: H / 2 };
let today = [];          // runs stored today (for attract top 3 and percentile)
let top3 = [];           // cached: ranking every frame was O(n^2) per frame on a busy day
let shownDay = '';
let session = null;      // the run in progress
let result = null;       // finished run, before/after saving
let fx = [];             // short-lived hit markers

const seedFor = () => params.get('seed') || dailySeed(new Date()); // recomputed per run: a page left open for days still changes daily
const dayKey = () => localDay();
async function refreshToday() {
  shownDay = dayKey();
  try { today = await store.runsForDay(shownDay); } catch { today = []; }
  top3 = ordered(today).slice(0, 3);
}
setInterval(() => { if (dayKey() !== shownDay) refreshToday(); }, 30000); // roll over at midnight
refreshToday();
store.subscribe?.(() => refreshToday());

function startCountdown(now) {
  state = 'countdown';
  session = { day: dayKey(), seed: seedFor(), t0: now + COUNTDOWN_MS, events: null, shots: [], aimAt: new Map(), seen: new Set(), lastPhase: -1 };
  session.events = buildSchedule(session.seed);
  SFX.tick();
}

function finish() {
  const s = session;
  const stats = scoreRun(s.events, s.shots, [...s.aimAt.values()]);
  result = { stats, day: s.day, name: ['A', 'A', 'A'], slot: 0, saved: null, at: performance.now() };
  session = null;
  state = 'result';
}

async function save(nameStr) {
  const r = result; // keep a handle: the idle timer may reset `result` while the write is in flight
  if (r.saved || r.saving) return;
  r.saving = true;
  const s = r.stats;
  const run = {
    day: r.day, at: Date.now(), name: nameStr, event: '',
    score: s.score, reactionMs: s.reactionMs == null ? null : Math.round(s.reactionMs),
    offsetPx: s.offsetPx == null ? null : Math.round(s.offsetPx),
    discipline: s.discipline, hits: s.hits, heads: s.heads, enemies: s.enemies, misses: s.misses, wrongShots: s.wrongShots,
  };
  try {
    const rec = await store.addRun(run);
    await refreshToday();
    r.saved = rec;
    r.rank = store.rankOf(today, rec);
  } catch (err) {
    r.saved = { error: String(err) };
  }
  r.savedAt = performance.now();
  if (result === r) state = 'saved';
}

// ---------- input ----------
canvas.addEventListener('pointermove', e => { pointer = toWorld(e); lastInput = performance.now(); });
canvas.addEventListener('contextmenu', e => e.preventDefault()); // no browser menu over the booth screen
canvas.addEventListener('pointerdown', e => {
  if (!e.isPrimary || e.button > 0) return;
  const p = toWorld(e);
  pointer = p;
  lastInput = performance.now();
  if (state === 'attract') return startCountdown(e.timeStamp);
  if (state === 'play') return shoot(e.timeStamp, p);
  if (state === 'result') return justArrived(result.at) || clickInitials(p);
  if (state === 'saved') return justArrived(result.savedAt) || backToAttract();
});
addEventListener('keydown', e => {
  if (e.repeat) return;
  lastInput = performance.now();
  if (e.key === 'f' || e.key === 'F') return document.documentElement.requestFullscreen?.();
  if (state === 'attract' && (e.key === ' ' || e.key === 'Enter')) return startCountdown(performance.now());
  if (state === 'result') {
    const r = result;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const i = LETTERS.indexOf(r.name[r.slot]) + (e.key === 'ArrowUp' ? 1 : -1);
      r.name[r.slot] = LETTERS[(i + 26) % 26];
    } else if (e.key === 'ArrowRight') r.slot = Math.min(2, r.slot + 1);
    else if (e.key === 'ArrowLeft') r.slot = Math.max(0, r.slot - 1);
    else if (e.key === 'Enter' && !justArrived(r.at)) save(r.name.join(''));
  } else if (state === 'saved' && e.key === 'Enter' && !justArrived(result.savedAt)) backToAttract();
});

// ignore input for a moment after a screen appears, so a double click does not skip the rank card
const justArrived = since => performance.now() - since < 600;

function backToAttract() {
  result = null;
  state = 'attract';
}

function shoot(ts, p) {
  const s = session, t = ts - s.t0;
  if (t < 0 || t > SESSION_MS) return;
  s.shots.push({ t, x: p.x, y: p.y });
  // feedback only; the score itself is computed once by scoreRun() at the end
  const ev = s.events.find(ev => exposure(ev, t) > 0);
  const g2 = ev && targetGeom(ev, t);
  let kind = 'miss';
  if (g2) {
    if (Math.hypot(p.x - g2.head.x, p.y - g2.head.y) <= g2.head.r) kind = 'head';
    else if (p.x >= g2.body.x && p.x <= g2.body.x + g2.body.w && p.y >= g2.body.y && p.y <= g2.body.y + g2.body.h) kind = 'body';
  }
  if (kind !== 'miss' && ev.kind !== 'enemy') kind = 'wrong';
  if (kind !== 'miss' && s.seen.has('shot' + ev.id)) kind = 'miss';
  if (kind !== 'miss') s.seen.add('shot' + ev.id);
  SFX[kind]();
  fx.push({ x: p.x, y: p.y, kind, t: performance.now() });
}

// ---------- on-screen keyboard for initials (mouse only) ----------
const KEY = { x0: 560, y0: 640, w: 74, h: 64, gap: 12, cols: 9 };
function keyRects() {
  const keys = [...LETTERS, '<', 'OK'];
  return keys.map((k, i) => {
    const col = i % KEY.cols, row = Math.floor(i / KEY.cols);
    const w = k === 'OK' ? KEY.w * 2 + KEY.gap : KEY.w;
    return { k, x: KEY.x0 + col * (KEY.w + KEY.gap), y: KEY.y0 + row * (KEY.h + KEY.gap), w, h: KEY.h };
  });
}
function clickInitials(p) {
  const hit = keyRects().find(r => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
  if (!hit) return;
  const r = result;
  SFX.tick();
  if (hit.k === 'OK') return save(r.name.join(''));
  if (hit.k === '<') { r.slot = Math.max(0, r.slot - 1); return; }
  r.name[r.slot] = hit.k;
  r.slot = Math.min(2, r.slot + 1);
}

// ---------- drawing ----------
const COL = {
  bg: '#0b0f17', floor: '#121a27', wall: '#1d2a3d', wallEdge: '#2c3f5c', text: '#e8eef7', dim: '#8aa0bd',
  enemy: '#ff5a4e', friend: '#35a6ff', decoy: '#59f0d8', accent: '#35a6ff', gold: '#ffc94d',
};
const font = (px, w = 700) => `${w} ${px}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
function text(s, x, y, px, color = COL.text, align = 'center', w = 700) {
  g.font = font(px, w); g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
  g.fillText(s, x, y);
}

// Background is static: paint it once into an offscreen canvas and blit it every frame.
let bgCache = null;
function paintBackground(c) {
  // sky / back wall
  let gr = c.createLinearGradient(0, 0, 0, 760);
  gr.addColorStop(0, '#070a11'); gr.addColorStop(0.65, '#0e1522'); gr.addColorStop(1, '#16233a');
  c.fillStyle = gr; c.fillRect(0, 0, W, 760);
  // back wall panels with a faint horizon glow
  c.fillStyle = '#0f1828'; c.fillRect(0, 250, W, 510);
  c.strokeStyle = '#1a2840'; c.lineWidth = 2;
  for (let x = 0; x <= W; x += 160) { c.beginPath(); c.moveTo(x, 250); c.lineTo(x, 760); c.stroke(); }
  c.beginPath(); c.moveTo(0, 250); c.lineTo(W, 250); c.moveTo(0, 520); c.lineTo(W, 520); c.stroke();
  gr = c.createLinearGradient(0, 640, 0, 760);
  gr.addColorStop(0, 'rgba(53,166,255,0)'); gr.addColorStop(1, 'rgba(53,166,255,0.10)');
  c.fillStyle = gr; c.fillRect(0, 640, W, 120);
  // floor with a perspective grid toward a vanishing point above the centre
  gr = c.createLinearGradient(0, 760, 0, H);
  gr.addColorStop(0, '#152033'); gr.addColorStop(1, '#0a0f18');
  c.fillStyle = gr; c.fillRect(0, 760, W, H - 760);
  c.strokeStyle = 'rgba(53,166,255,0.10)'; c.lineWidth = 2;
  for (let x = -1920; x <= W + 1920; x += 240) { c.beginPath(); c.moveTo(W / 2 + (x - W / 2) * 0.18, 760); c.lineTo(x, H); c.stroke(); }
  for (let k = 1; k <= 6; k++) { const y = 760 + (H - 760) * (k / 6) ** 1.8; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  c.fillStyle = '#2c3f5c'; c.fillRect(0, 758, W, 3);
  // cover pieces: doors and an arch are wall segments, crates are stacked boxes
  for (const e of EDGES) {
    const w = 220, x = e.dir > 0 ? e.x - w : e.x, top = e.headY - 120, h = 760 - top;
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.ellipse(x + w / 2, 764, w * 0.62, 16, 0, 0, Math.PI * 2); c.fill();
    const crate = e.id.includes('crate');
    gr = c.createLinearGradient(x, 0, x + w, 0);
    gr.addColorStop(0, crate ? '#2a2f3a' : '#1c2a3f'); gr.addColorStop(1, crate ? '#353b48' : '#243650');
    c.fillStyle = gr; c.fillRect(x, top, w, h);
    c.strokeStyle = crate ? '#4a5263' : '#30476a'; c.lineWidth = 4;
    if (crate) {
      const rows = Math.max(1, Math.round(h / 150)), rh = h / rows;
      for (let r = 0; r < rows; r++) {
        const y = top + r * rh;
        c.strokeRect(x + 6, y + 6, w - 12, rh - 12);
        c.beginPath(); c.moveTo(x + 6, y + 6); c.lineTo(x + w - 6, y + rh - 6); c.moveTo(x + w - 6, y + 6); c.lineTo(x + 6, y + rh - 6); c.stroke();
      }
      c.fillStyle = '#f5a623'; c.fillRect(x, top, w, 8); // hazard trim on top
    } else {
      for (let y = top + 60; y < 760; y += 90) { c.beginPath(); c.moveTo(x + 14, y); c.lineTo(x + w - 14, y); c.stroke(); }
      c.fillStyle = '#35a6ff'; c.globalAlpha = 0.5; c.fillRect(x + 20, top + 24, 46, 8); c.globalAlpha = 1; // panel light
    }
    // lit edge on the open side: where the peek comes from
    c.fillStyle = '#5a7fb0'; c.fillRect(e.dir > 0 ? e.x - 6 : e.x, top, 6, h);
  }
  // vignette
  gr = c.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 1.05);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
  c.fillStyle = gr; c.fillRect(0, 0, W, H);
}
function drawScene() {
  if (!bgCache) {
    bgCache = document.createElement('canvas'); bgCache.width = W; bgCache.height = H;
    paintBackground(bgCache.getContext('2d'));
  }
  g.drawImage(bgCache, 0, 0);
}

// One figure shape for all three kinds; hit boxes stay the engine's head circle + body rect.
function figurePath(geo) {
  const { head, body } = geo, r = 22;
  g.beginPath();
  g.roundRect(body.x, body.y + 6, body.w, body.h * 0.58, [r, r, 8, 8]); // torso with shoulders
  g.rect(body.x + 8, body.y + body.h * 0.58, body.w / 2 - 12, body.h * 0.42); // legs
  g.rect(body.x + body.w / 2 + 4, body.y + body.h * 0.58, body.w / 2 - 12, body.h * 0.42);
  g.rect(head.x - 9, head.y + head.r - 4, 18, 14); // neck
  g.moveTo(head.x + head.r, head.y); g.arc(head.x, head.y, head.r, 0, Math.PI * 2);
}

function drawTarget(ev, t, flicker) {
  const geo = targetGeom(ev, t);
  if (!geo) return;
  const e = EDGES.find(x => x.id === ev.edge);
  g.save();
  // clip so the target only shows on the open side of its cover edge
  g.beginPath();
  if (e.dir > 0) g.rect(e.x, 0, W - e.x, H); else g.rect(0, 0, e.x, H);
  g.clip();
  const c = COL[ev.kind], { head, body } = geo;
  if (ev.kind === 'decoy') {
    g.globalAlpha = flicker ? 0.35 : 0.8;
    figurePath(geo);
    g.fillStyle = 'rgba(89,240,216,0.18)'; g.fill();
    g.strokeStyle = c; g.lineWidth = 4; g.setLineDash([10, 8]); g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(89,240,216,0.35)'; // scanlines
    for (let y = body.y + ((t / 12) % 12); y < body.y + body.h; y += 12) g.fillRect(body.x, y, body.w, 2);
  } else {
    g.shadowColor = c; g.shadowBlur = 24;
    figurePath(geo);
    const gr = g.createLinearGradient(body.x, 0, body.x + body.w, 0);
    gr.addColorStop(0, c); gr.addColorStop(1, ev.kind === 'enemy' ? '#b8322b' : '#1d6fb3');
    g.fillStyle = gr; g.fill();
    g.shadowBlur = 0;
    // visor: tells you which way the figure faces
    g.fillStyle = ev.kind === 'enemy' ? '#ffe08a' : '#d9f0ff';
    g.beginPath(); g.roundRect(head.x - e.dir * 4 - 15, head.y - 6, 30, 9, 4); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(body.x, body.y + body.h * 0.36, body.w, 10); // belt
    if (ev.kind === 'friend') { // friendly marker: chevron above the head
      g.beginPath();
      g.moveTo(head.x - 18, head.y - 52); g.lineTo(head.x, head.y - 36); g.lineTo(head.x + 18, head.y - 52);
      g.lineWidth = 6; g.strokeStyle = c; g.stroke();
    }
  }
  g.restore();
}

function drawCrosshair(p) {
  g.strokeStyle = '#ffffff'; g.lineWidth = 3;
  const gap = 8, len = 18;
  g.beginPath();
  g.moveTo(p.x - gap - len, p.y); g.lineTo(p.x - gap, p.y);
  g.moveTo(p.x + gap, p.y); g.lineTo(p.x + gap + len, p.y);
  g.moveTo(p.x, p.y - gap - len); g.lineTo(p.x, p.y - gap);
  g.moveTo(p.x, p.y + gap); g.lineTo(p.x, p.y + gap + len);
  g.stroke();
  g.fillStyle = '#ffffff'; g.fillRect(p.x - 2, p.y - 2, 4, 4);
}

function drawFx(now) {
  fx = fx.filter(f => now - f.t < 450);
  for (const f of fx) {
    const k = 1 - (now - f.t) / 450;
    g.globalAlpha = k;
    const c = { head: COL.gold, body: '#ffffff', wrong: COL.enemy, miss: COL.dim }[f.kind];
    g.strokeStyle = c; g.lineWidth = 4;
    const r = 16 + (1 - k) * 20;
    g.beginPath();
    g.moveTo(f.x - r, f.y - r); g.lineTo(f.x - r / 2, f.y - r / 2);
    g.moveTo(f.x + r, f.y - r); g.lineTo(f.x + r / 2, f.y - r / 2);
    g.moveTo(f.x - r, f.y + r); g.lineTo(f.x - r / 2, f.y + r / 2);
    g.moveTo(f.x + r, f.y + r); g.lineTo(f.x + r / 2, f.y + r / 2);
    g.stroke();
    if (f.kind === 'wrong') { // red edge flash: the mistake is felt, not just read
      g.strokeStyle = COL.enemy; g.lineWidth = 24 * k; g.strokeRect(0, 0, W, H); g.strokeStyle = c; g.lineWidth = 4;
    }
    if (f.kind === 'head') { g.beginPath(); g.arc(f.x, f.y, 10 + (1 - k) * 60, 0, Math.PI * 2); g.stroke(); }
    if (f.kind === 'head') text('HEADSHOT', f.x, f.y - 60, 28, COL.gold);
    if (f.kind === 'wrong') text('HOLD FIRE', f.x, f.y - 60, 28, COL.enemy);
    g.globalAlpha = 1;
  }
}

function legend(x, y) {
  const items = [['enemy', 'ENEMY: shoot'], ['decoy', 'HOLOGRAM: hold'], ['friend', 'TEAMMATE: hold']];
  items.forEach(([k, label], i) => {
    const yy = y + i * 56;
    g.fillStyle = COL[k];
    if (k === 'decoy') { g.strokeStyle = COL[k]; g.lineWidth = 4; g.setLineDash([6, 5]); g.strokeRect(x, yy - 18, 36, 36); g.setLineDash([]); }
    else g.fillRect(x, yy - 18, 36, 36);
    text(label, x + 56, yy, 34, COL.text, 'left');
  });
}

function drawAttract(now) {
  // demo loop: a scripted target peeks so the screen is never static
  const demo = { id: -1, t: 0, edge: EDGES[Math.floor(now / 2400) % EDGES.length].id, kind: ['enemy', 'decoy', 'friend'][Math.floor(now / 2400) % 3], dur: 1400 };
  drawTarget(demo, now % 2400, Math.floor(now / 90) % 2);
  g.fillStyle = 'rgba(11,15,23,0.72)'; g.fillRect(0, 0, W, 300);
  text('PEEK', W / 2, 110, 120, COL.text, 'center', 900);
  text('Hold the angle. 60 seconds. Shoot enemies, hold fire on the rest.', W / 2, 210, 40, COL.dim, 'center', 500);
  legend(120, 860);
  const pulse = 0.6 + 0.4 * Math.sin(now / 300);
  g.globalAlpha = 0.55 + 0.45 * pulse;
  text('CLICK TO PLAY', W / 2, 960, 64, COL.accent);
  g.globalAlpha = 1;
  const top = top3;
  text(top.length ? "TODAY'S TOP 3" : 'Be the first on the board', W - 120, 830, 34, COL.gold, 'right');
  top.forEach((r, i) => text(`${i + 1}. ${r.name}  ${r.score}`, W - 120, 885 + i * 52, 40, COL.text, 'right'));
}

function drawHud(t) {
  const phase = PHASES.findIndex(p => t >= p.from && t < p.to);
  const left = Math.max(0, Math.ceil((SESSION_MS - t) / 1000));
  g.fillStyle = '#1d2a3d'; g.fillRect(0, 0, W, 8);
  g.fillStyle = left <= 10 ? COL.enemy : COL.accent; g.fillRect(0, 0, W * Math.max(0, 1 - t / SESSION_MS), 8);
  text(String(left), W / 2, 70, 72, left <= 10 ? COL.enemy : COL.text, 'center', 900);
  if (phase >= 0) text(`${phase + 1}/3  ${PHASES[phase].name.toUpperCase()}`, 60, 60, 34, COL.dim, 'left');
  // announce each phase for 2.5 s with the target types it adds
  const since = phase >= 0 ? t - PHASES[phase].from : 0;
  if (phase >= 0 && since < 2500) {
    g.globalAlpha = Math.min(1, (2500 - since) / 400);
    g.fillStyle = 'rgba(11,15,23,0.8)'; g.fillRect(W / 2 - 520, 150, 1040, 120);
    const msg = ['Enemies only. Pre-aim head height.', 'Holograms flicker out fast: hold fire.', 'Teammates cross: only shoot red.'][phase];
    text(msg, W / 2, 210, 42, phase === 0 ? COL.text : phase === 1 ? COL.decoy : COL.friend);
    g.globalAlpha = 1;
  }
}

function pct(x) { return x == null ? '-' : Math.round(x * 100) + '%'; }
function fmtMs(x) { return x == null ? '-' : Math.round(x) + ' ms'; }

function drawResult() {
  const s = result.stats;
  g.fillStyle = 'rgba(11,15,23,0.92)'; g.fillRect(0, 0, W, H);
  text('RUN COMPLETE', W / 2, 90, 48, COL.dim);
  text(String(s.score), W / 2, 200, 140, COL.gold, 'center', 900);
  const cards = [
    ['REACTION', fmtMs(s.reactionMs), 'median, hits only'],
    ['CROSSHAIR OFFSET', s.offsetPx == null ? '-' : Math.round(s.offsetPx) + ' px', 'from the head, at first peek'],
    ['DISCIPLINE', pct(s.discipline), `${s.holds - s.wrongShots}/${s.holds} held fire`],
    ['HITS', `${s.hits}/${s.enemies}`, `${s.heads} headshots`],
  ];
  cards.forEach(([label, value, sub], i) => {
    const x = 180 + i * 400;
    g.fillStyle = '#121a27'; g.beginPath(); g.roundRect(x, 300, 360, 200, 16); g.fill();
    g.fillStyle = [COL.accent, COL.gold, COL.decoy, COL.enemy][i]; g.fillRect(x + 24, 300, 312, 5);
    text(label, x + 180, 340, 30, COL.dim);
    text(value, x + 180, 410, 64, COL.text, 'center', 900);
    text(sub, x + 180, 470, 24, COL.dim, 'center', 500);
  });
  if (state === 'result') {
    text('ENTER YOUR INITIALS', W / 2, 545, 34, COL.dim);
    result.name.forEach((ch, i) => {
      g.fillStyle = i === result.slot ? COL.accent : '#2c3f5c';
      g.fillRect(W / 2 - 165 + i * 120, 612, 90, 6);
      text(ch, W / 2 - 120 + i * 120, 592, 44, COL.text, 'center', 900);
    });
    for (const r of keyRects()) {
      const over = pointer.x >= r.x && pointer.x <= r.x + r.w && pointer.y >= r.y && pointer.y <= r.y + r.h;
      g.fillStyle = over ? '#2c3f5c' : '#1d2a3d';
      g.fillRect(r.x, r.y, r.w, r.h);
      text(r.k, r.x + r.w / 2, r.y + r.h / 2, 30, r.k === 'OK' ? COL.gold : COL.text);
    }
  } else {
    const r = result.saved;
    if (r?.error) text('Could not save this run: ' + r.error, W / 2, 640, 32, COL.enemy);
    else {
      text(`${result.saved.name}: #${result.rank} of ${today.length} today`, W / 2, 640, 64, COL.gold, 'center', 900);
      const better = today.filter(x => x.score < result.saved.score).length;
      if (today.length > 1) text(`You beat ${Math.round(100 * better / (today.length - 1))}% of today's players`, W / 2, 730, 40, COL.text);
    }
    text('Click to finish', W / 2, 900, 36, COL.dim);
  }
}

// ---------- main loop ----------
function frame(now) {
  requestAnimationFrame(frame); // first, so one bad frame can never stop an unattended booth
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(scale, 0, 0, scale, ox, oy);
  drawScene();

  if (state === 'attract') drawAttract(now);

  if (state === 'countdown') {
    const left = session.t0 - now;
    if (left <= 0) { state = 'play'; SFX.go(); }
    else {
      text('Pre-aim at head height', W / 2, 200, 48, COL.dim);
      text(String(Math.ceil(left / 1000)), W / 2, H / 2, 200, COL.text, 'center', 900);
      const n = Math.ceil(left / 1000);
      if (session.lastTick !== n) { session.lastTick = n; SFX.tick(); }
    }
  }

  if (state === 'play') {
    const t = now - session.t0;
    for (const ev of session.events) {
      if (exposure(ev, t) <= 0) continue;
      // crosshair position at the first frame a target is visible = the pre-aim measurement
      if (!session.aimAt.has(ev.id)) session.aimAt.set(ev.id, { id: ev.id, x: pointer.x, y: pointer.y });
      drawTarget(ev, t, Math.floor(t / 70) % 2);
    }
    drawHud(t);
    if (t >= SESSION_MS) finish();
  }

  if (state === 'result' || state === 'saved') drawResult();
  if (state !== 'attract' || now - lastInput < 4000) drawFx(now);
  drawCrosshair(pointer);

  // booth safety: nobody touching it for a while returns to attract, discarding a half-finished run
  const idleFrom = Math.max(lastInput, result?.at ?? 0, result?.savedAt ?? 0);
  if (state !== 'attract' && now - idleFrom > IDLE_RESET_MS && state !== 'play' && state !== 'countdown') {
    if (state === 'result') {
      const st = result.stats;
      if (st.hits + st.misses + st.wrongShots === 0) backToAttract(); // nobody played: keep it off the board
      else if (!result.saving) save('FAN').then(backToAttract);
    } else backToAttract();
  }
  if (state === 'saved' && now - result.savedAt > RESULT_AUTO_MS) backToAttract();
}
requestAnimationFrame(frame);

// test hooks for the recorder and QA scripts (read-only state)
window.__peek = { get state() { return state; }, get session() { return session; }, get result() { return result; }, get seed() { return session?.seed ?? seedFor(); } };

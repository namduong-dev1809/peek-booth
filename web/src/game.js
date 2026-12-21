// Game page: rendering, input and the booth state machine. Rules and scoring live in engine.js.
import {
  W, H, SESSION_MS, PHASES, EDGES, TARGET,
  buildSchedule, dailySeed, targetGeom, exposure, scoreRun,
} from './engine.js';
import * as store from './store.js';

const params = new URLSearchParams(location.search);
const IDLE_RESET_MS = 20000;
const COUNTDOWN_MS = 3000;
const RESULT_AUTO_MS = 15000;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const canvas = document.getElementById('c');
const g = canvas.getContext('2d');
if (params.has('split')) {
  document.body.classList.add('split');
  document.getElementById('board').src = 'board.html';
}
if ('serviceWorker' in navigator && !params.has('nosw')) navigator.serviceWorker.register('sw.js');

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
let session = null;      // the run in progress
let result = null;       // finished run, before/after saving
let fx = [];             // short-lived hit markers

const seed = params.get('seed') || dailySeed(new Date());
const dayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
async function refreshToday() {
  try { today = await store.runsForDay(dayKey()); } catch { today = []; }
}
refreshToday();
store.subscribe?.(() => refreshToday());

function startCountdown(now) {
  state = 'countdown';
  session = { t0: now + COUNTDOWN_MS, events: buildSchedule(seed), shots: [], aimAt: new Map(), seen: new Set(), lastPhase: -1 };
  SFX.tick();
}

function finish() {
  const s = session;
  const stats = scoreRun(s.events, s.shots, [...s.aimAt.values()]);
  result = { stats, name: ['A', 'A', 'A'], slot: 0, saved: null, at: performance.now() };
  session = null;
  state = 'result';
}

async function save(nameStr) {
  if (result.saved || result.saving) return;
  result.saving = true;
  const s = result.stats;
  const run = {
    day: dayKey(), at: Date.now(), name: nameStr, event: '',
    score: s.score, reactionMs: s.reactionMs == null ? null : Math.round(s.reactionMs),
    offsetPx: s.offsetPx == null ? null : Math.round(s.offsetPx),
    discipline: s.discipline, hits: s.hits, heads: s.heads, enemies: s.enemies, misses: s.misses, wrongShots: s.wrongShots,
  };
  try {
    const rec = await store.addRun(run);
    await refreshToday();
    result.saved = rec;
    result.rank = store.rankOf(today, rec);
  } catch (err) {
    result.saved = { error: String(err) };
  }
  result.savedAt = performance.now();
  state = 'saved';
}

// ---------- input ----------
canvas.addEventListener('pointermove', e => { pointer = toWorld(e); lastInput = performance.now(); });
canvas.addEventListener('pointerdown', e => {
  const p = toWorld(e);
  pointer = p;
  lastInput = performance.now();
  if (state === 'attract') return startCountdown(e.timeStamp);
  if (state === 'play') return shoot(e.timeStamp, p);
  if (state === 'result') return clickInitials(p);
  if (state === 'saved') return backToAttract();
});
addEventListener('keydown', e => {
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
    else if (e.key === 'Enter') save(r.name.join(''));
  } else if (state === 'saved' && e.key === 'Enter') backToAttract();
});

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

function drawScene() {
  g.fillStyle = COL.bg; g.fillRect(0, 0, W, H);
  g.fillStyle = COL.floor; g.fillRect(0, 760, W, H - 760);
  // cover: one block per edge, the target hides behind it
  for (const e of EDGES) {
    const w = 220, x = e.dir > 0 ? e.x - w : e.x;
    const top = e.headY - 120;
    g.fillStyle = COL.wall; g.fillRect(x, top, w, 760 - top);
    g.fillStyle = COL.wallEdge; g.fillRect(e.dir > 0 ? e.x - 6 : e.x, top, 6, 760 - top);
  }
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
  const c = COL[ev.kind];
  if (ev.kind === 'decoy') {
    g.globalAlpha = flicker ? 0.45 : 0.85;
    g.strokeStyle = c; g.lineWidth = 5; g.setLineDash([10, 8]);
    g.strokeRect(geo.body.x, geo.body.y, geo.body.w, geo.body.h);
    g.beginPath(); g.arc(geo.head.x, geo.head.y, geo.head.r, 0, Math.PI * 2); g.stroke();
  } else {
    g.fillStyle = c;
    g.fillRect(geo.body.x, geo.body.y, geo.body.w, geo.body.h);
    g.beginPath(); g.arc(geo.head.x, geo.head.y, geo.head.r, 0, Math.PI * 2); g.fill();
    if (ev.kind === 'friend') { // friendly marker: chevron above the head
      g.beginPath();
      g.moveTo(geo.head.x - 18, geo.head.y - 52); g.lineTo(geo.head.x, geo.head.y - 36); g.lineTo(geo.head.x + 18, geo.head.y - 52);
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
  g.globalAlpha = pulse;
  text('CLICK TO PLAY', W / 2, 960, 64, COL.accent);
  g.globalAlpha = 1;
  const top = [...today].sort((a, b) => store.rankOf(today, a) - store.rankOf(today, b)).slice(0, 3);
  text(top.length ? "TODAY'S TOP 3" : 'Be the first on the board', W - 120, 830, 34, COL.gold, 'right');
  top.forEach((r, i) => text(`${i + 1}. ${r.name}  ${r.score}`, W - 120, 885 + i * 52, 40, COL.text, 'right'));
}

function drawHud(t) {
  const phase = PHASES.findIndex(p => t >= p.from && t < p.to);
  const left = Math.max(0, Math.ceil((SESSION_MS - t) / 1000));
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

function drawResult(now) {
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
    g.fillStyle = '#121a27'; g.fillRect(x, 300, 360, 200);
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

  if (state === 'result' || state === 'saved') drawResult(now);
  if (state !== 'attract' || now - lastInput < 4000) drawFx(now);
  drawCrosshair(pointer);

  // booth safety: nobody touching it for a while returns to attract, discarding a half-finished run
  if (state !== 'attract' && now - lastInput > IDLE_RESET_MS && state !== 'play' && state !== 'countdown') {
    if (state === 'result') save('FAN').then(backToAttract); else backToAttract();
  }
  if (state === 'saved' && now - result.savedAt > RESULT_AUTO_MS) backToAttract();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// test hooks for the recorder and QA scripts (read-only state)
window.__peek = { get state() { return state; }, get session() { return session; }, get result() { return result; }, seed };

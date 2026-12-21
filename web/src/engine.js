// Pure game logic: no DOM. Runs in the browser and in Node tests.
// Coordinates are in a fixed 1920x1080 world; the renderer scales to the screen.

export const W = 1920, H = 1080;
export const SESSION_MS = 60000;
export const PHASES = [
  { name: 'Hold the angle', from: 0, to: 20000, mix: { enemy: 1 } },
  { name: 'Jiggle baits', from: 20000, to: 40000, mix: { enemy: 0.6, decoy: 0.4 } },
  { name: 'Crossfire', from: 40000, to: 60000, mix: { enemy: 0.55, decoy: 0.15, friend: 0.3 } },
];

// Cover edges: where a target can peek from. dir = side the target slides out to.
// headY is fixed per edge, like a real map angle: holding it at head height is the skill.
export const EDGES = [
  { id: 'L-door', x: 380, headY: 470, dir: 1 },
  { id: 'L-crate', x: 600, headY: 610, dir: -1 },
  { id: 'C-arch', x: 1180, headY: 420, dir: 1 },
  { id: 'R-crate', x: 1400, headY: 600, dir: -1 },
  { id: 'R-door', x: 1760, headY: 480, dir: -1 },
];

export const TARGET = { headR: 26, bodyW: 70, bodyH: 190, slideMs: 110 };
// How long each kind stays exposed (ms). Decoys and friends retreat on their own.
const EXPOSE = { enemy: [900, 1300], decoy: [260, 420], friend: [700, 1000] };

// mulberry32: small seeded PRNG, so every player on the same day gets the same run.
export function rng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : hash(String(seed));
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

// local calendar day, so the schedule changes at the booth's midnight, same day key as the board
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dailySeed = (date = new Date()) => 'peek-' + localDay(date);

const pick = (r, mix) => {
  let x = r();
  for (const [k, p] of Object.entries(mix)) { if ((x -= p) < 0) return k; }
  return Object.keys(mix).at(-1);
};

// Spawn schedule for one session. One target on screen at a time; gaps shrink per phase.
export function buildSchedule(seed) {
  const r = rng(seed);
  const events = [];
  let t = 1200, lastEdge = -1;
  while (t < SESSION_MS - 1500) {
    const phase = PHASES.findIndex(p => t >= p.from && t < p.to);
    const kind = pick(r, PHASES[phase].mix);
    let e;
    do { e = Math.floor(r() * EDGES.length); } while (e === lastEdge);
    lastEdge = e;
    const [lo, hi] = EXPOSE[kind];
    const dur = Math.round(lo + r() * (hi - lo));
    events.push({ id: events.length, t, edge: EDGES[e].id, kind, dur, phase });
    const gap = [900, 700, 600][phase] + r() * 900;
    t += dur + Math.round(gap);
  }
  return events;
}

const edgeById = Object.fromEntries(EDGES.map(e => [e.id, e]));

// Fraction of the target that is out of cover at time t (0..1).
export function exposure(ev, t) {
  const dt = t - ev.t;
  if (dt < 0 || dt > ev.dur + TARGET.slideMs) return 0;
  if (dt < TARGET.slideMs) return dt / TARGET.slideMs;
  if (dt > ev.dur) return 1 - (dt - ev.dur) / TARGET.slideMs;
  return 1;
}

// Head centre of a fully exposed target.
export function headPos(ev) {
  const e = edgeById[ev.edge];
  return { x: e.x + e.dir * (TARGET.bodyW / 2 + 8), y: e.headY };
}

// Current head and body boxes, following the slide.
export function targetGeom(ev, t) {
  const k = exposure(ev, t);
  if (k <= 0) return null;
  const e = edgeById[ev.edge];
  const full = headPos(ev);
  const x = e.x + (full.x - e.x) * k;
  return {
    head: { x, y: full.y, r: TARGET.headR },
    body: { x: x - TARGET.bodyW / 2, y: full.y + TARGET.headR, w: TARGET.bodyW, h: TARGET.bodyH },
  };
}

export function hitTest(ev, t, x, y) {
  const g = targetGeom(ev, t);
  if (!g) return null;
  if (Math.hypot(x - g.head.x, y - g.head.y) <= g.head.r) return 'head';
  const b = g.body;
  if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return 'body';
  return null;
}

const median = a => {
  if (!a.length) return null;
  const s = [...a].sort((p, q) => p - q), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Score a finished run.
 * shots: [{ t, x, y }] in session ms and world px.
 * aimAt: [{ id, x, y }] crosshair position at the first frame each target was visible.
 */
export function scoreRun(events, shots, aimAt = []) {
  const res = new Map(events.map(ev => [ev.id, { ev, hit: null, at: null }]));
  let misses = 0;
  for (const s of shots) {
    const ev = events.find(ev => res.get(ev.id).hit === null && hitTest(ev, s.t, s.x, s.y));
    if (!ev) { misses++; continue; }
    const r = res.get(ev.id);
    r.hit = hitTest(ev, s.t, s.x, s.y);
    r.at = s.t;
  }
  const rows = [...res.values()];
  const enemies = rows.filter(r => r.ev.kind === 'enemy');
  const holds = rows.filter(r => r.ev.kind !== 'enemy');
  const hits = enemies.filter(r => r.hit);
  const reactions = hits.map(r => r.at - r.ev.t);
  const aim = new Map(aimAt.map(a => [a.id, a]));
  const offsets = enemies.filter(r => aim.has(r.ev.id)).map(r => {
    const a = aim.get(r.ev.id), h = headPos(r.ev);
    return Math.hypot(a.x - h.x, a.y - h.y);
  });
  const heads = hits.filter(r => r.hit === 'head').length;
  const wrongShots = holds.filter(r => r.hit).length;
  const score = Math.max(0,
    hits.length * 100 + heads * 50
    + Math.round(hits.reduce((s, r) => s + Math.max(0, 600 - (r.at - r.ev.t)), 0) / 4)
    - wrongShots * 150 - misses * 20);
  return {
    score,
    enemies: enemies.length,
    hits: hits.length,
    heads,
    misses,
    reactionMs: median(reactions),
    offsetPx: median(offsets),
    discipline: holds.length ? (holds.length - wrongShots) / holds.length : 1,
    holds: holds.length,
    wrongShots,
  };
}

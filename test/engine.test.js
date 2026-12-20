import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSchedule, scoreRun, headPos, hitTest, exposure, SESSION_MS, PHASES, TARGET } from '../web/src/engine.js';

test('same seed gives the same schedule, other seed differs', () => {
  assert.deepEqual(buildSchedule('peek-2027-01-01'), buildSchedule('peek-2027-01-01'));
  assert.notDeepEqual(buildSchedule('peek-2027-01-01'), buildSchedule('peek-2027-01-02'));
});

test('schedule fits the session, never overlaps, follows phase mix', () => {
  for (const seed of ['a', 'b', 'c', 'peek-2026-12-20']) {
    const ev = buildSchedule(seed);
    assert.ok(ev.length > 25, 'enough targets in 60 s');
    for (let i = 0; i < ev.length; i++) {
      assert.ok(ev[i].t + ev[i].dur + TARGET.slideMs <= SESSION_MS);
      if (i) assert.ok(ev[i].t > ev[i - 1].t + ev[i - 1].dur + TARGET.slideMs, 'one target at a time');
      if (i) assert.notEqual(ev[i].edge, ev[i - 1].edge);
    }
    assert.ok(ev.filter(e => e.phase === 0).every(e => e.kind === 'enemy'));
    assert.ok(!ev.some(e => e.phase < 2 && e.kind === 'friend'));
  }
});

test('perfect player: head shots at 250 ms, never shoots decoys or friends', () => {
  const ev = buildSchedule('peek-2026-12-20');
  const shots = ev.filter(e => e.kind === 'enemy').map(e => ({ t: e.t + 250, ...headPos(e) }));
  const aim = ev.map(e => ({ id: e.id, ...headPos(e) }));
  const s = scoreRun(ev, shots, aim);
  assert.equal(s.hits, s.enemies);
  assert.equal(s.heads, s.enemies);
  assert.equal(s.reactionMs, 250);
  assert.equal(s.offsetPx, 0);
  assert.equal(s.discipline, 1);
  assert.equal(s.misses, 0);
});

test('trigger-happy player loses discipline and points', () => {
  const ev = buildSchedule('peek-2026-12-20');
  const all = ev.map(e => ({ t: e.t + 200, ...headPos(e) }));
  const good = ev.filter(e => e.kind === 'enemy').map(e => ({ t: e.t + 200, ...headPos(e) }));
  const sAll = scoreRun(ev, all), sGood = scoreRun(ev, good);
  assert.ok(sAll.wrongShots > 0);
  assert.ok(sAll.discipline < 1);
  assert.ok(sAll.score < sGood.score);
});

test('shot before the target appears or after it hides is a miss', () => {
  const [e] = buildSchedule('x');
  const h = headPos(e);
  assert.equal(hitTest(e, e.t - 10, h.x, h.y), null);
  assert.equal(hitTest(e, e.t + e.dur + TARGET.slideMs + 1, h.x, h.y), null);
  assert.equal(exposure(e, e.t + TARGET.slideMs / 2), 0.5);
  const s = scoreRun([e], [{ t: e.t - 10, ...h }]);
  assert.equal(s.misses, 1);
  assert.equal(s.reactionMs, null);
});

test('phases cover the full session', () => {
  assert.equal(PHASES[0].from, 0);
  assert.equal(PHASES.at(-1).to, SESSION_MS);
});

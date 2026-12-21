import test from 'node:test';
import assert from 'node:assert/strict';
import { rankOf, validateRun } from '../web/src/store.js';

const validRun = overrides => ({
  day: '2026-12-21',
  at: 1797871680000,
  name: 'CXX',
  score: 1200,
  reactionMs: 250,
  offsetPx: 8.5,
  discipline: 0.9,
  hits: 8,
  heads: 5,
  enemies: 10,
  misses: 1,
  wrongShots: 1,
  event: 'Cloud9 booth',
  ...overrides,
});

test('rankOf sorts by score, then faster reaction, then earlier time', () => {
  const runs = [
    validRun({ name: 'AAA', score: 1000, reactionMs: 300, at: 10 }),
    validRun({ name: 'BBB', score: 1000, reactionMs: 250, at: 20 }),
    validRun({ name: 'CCC', score: 1100, reactionMs: 400, at: 30 }),
    validRun({ name: 'DDD', score: 1000, reactionMs: 250, at: 15 }),
  ];
  assert.equal(rankOf(runs, runs[2]), 1);
  assert.equal(rankOf(runs, runs[3]), 2);
  assert.equal(rankOf(runs, runs[1]), 3);
  assert.equal(rankOf(runs, runs[0]), 4);
});

test('rankOf places null reaction times after measured ties', () => {
  const runs = [
    validRun({ score: 1000, reactionMs: null, at: 10 }),
    validRun({ score: 1000, reactionMs: 350, at: 20 }),
  ];
  assert.equal(rankOf(runs, runs[1]), 1);
  assert.equal(rankOf(runs, runs[0]), 2);
});

test('validateRun accepts a valid record and nullable performance metrics', () => {
  const run = validRun({ reactionMs: null, offsetPx: null });
  assert.deepEqual(validateRun(run), run);
});

test('validateRun rejects invalid initials and non-finite numeric values', () => {
  assert.throws(() => validateRun(validRun({ name: 'abc' })), /three uppercase letters/);
  assert.throws(() => validateRun(validRun({ score: Infinity })), /finite number/);
  assert.throws(() => validateRun(validRun({ offsetPx: NaN })), /finite number or null/);
});

test('validateRun checks date format and discipline bounds', () => {
  assert.throws(() => validateRun(validRun({ day: '2026-02-30' })), /YYYY-MM-DD/);
  assert.throws(() => validateRun(validRun({ discipline: 1.1 })), /between 0 and 1/);
});
import test from 'node:test';
import assert from 'node:assert/strict';
import { runsToCsv } from '../web/src/csv.js';

const run = overrides => ({
  name: 'ABC',
  score: 1000,
  reactionMs: 250,
  offsetPx: 8,
  discipline: 0.9,
  hits: 8,
  enemies: 10,
  heads: 5,
  wrongShots: 1,
  at: 1797871680000,
  ...overrides,
});

test('runsToCsv ranks runs by score, reaction, then time', () => {
  const runs = [
    run({ name: 'LOW', score: 900, reactionMs: 200, at: 3000 }),
    run({ name: 'FAST', reactionMs: 100, at: 2000 }),
    run({ name: 'OLD', reactionMs: 100, at: 1000 }),
    run({ name: 'NULL', score: 950, reactionMs: null, at: 500 }),
  ];

  const rows = runsToCsv(runs).split('\r\n');

  assert.deepEqual(rows.slice(1).map(row => row.split(',').slice(0, 3)), [
    ['1', 'OLD', '1000'],
    ['2', 'FAST', '1000'],
    ['3', 'NULL', '950'],
    ['4', 'LOW', '900'],
  ]);
});

test('runsToCsv leaves null metrics empty and escapes comma and quote fields', () => {
  const csv = runsToCsv([run({
    name: 'A,"B',
    reactionMs: null,
    offsetPx: null,
    at: 1797871680000,
  })]);

  assert.equal(csv, [
    'rank,name,score,reactionMs,offsetPx,disciplinePct,hits,enemies,heads,wrongShots,at',
    `1,"A,""B",1000,,,90,8,10,5,1,${new Date(1797871680000).toISOString()}`,
  ].join('\r\n'));
});
// TEMPLATE: edit the FACTS section. Reads the project's data files (config "data": name -> path relative to this folder, e.g. "../../web/data/results.json")
// and writes rec/facts.json, the only source of numbers on screen and in narration. Never type a number into TSX or config.
// Also copies video.config.json to rec/config.json (the Remotion public dir).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const HERE = new URL('./', import.meta.url).pathname;
const REC = `${HERE}rec/`;
mkdirSync(REC, { recursive: true });
const cfg = JSON.parse(readFileSync(`${HERE}video.config.json`, 'utf8'));
const data = Object.fromEntries(Object.entries(cfg.data).map(([k, p]) => [k, JSON.parse(readFileSync(`${HERE}${p}`, 'utf8'))]));

// ---- FACTS: replace with your project's numbers. Each value is read or computed from `data`; `source` says where it came from. ----
const { baseline, ours } = data.results;
const facts = {
  baseline,
  ours,
  reductionPct: Math.round((1 - ours / baseline) * 100),
  source: { baseline: 'data/sample-results.json', ours: 'data/sample-results.json', reductionPct: '1 - ours/baseline' },
};
// -------------------------------------------------------------------------------------------------------------------------------------

writeFileSync(`${REC}facts.json`, JSON.stringify(facts, null, 1));
copyFileSync(`${HERE}video.config.json`, `${REC}config.json`);
console.log(facts);

// TEMPLATE: edit the FACTS section. Reads the project's data files (config "data": name -> path relative to this folder, e.g. "../../web/data/results.json")
// and writes rec/facts.json, the only source of numbers on screen and in narration. Never type a number into TSX or config.
// Also copies video.config.json to rec/config.json (the Remotion public dir).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { SESSION_MS } from '../../web/src/engine.js';

const HERE = new URL('./', import.meta.url).pathname;
const REC = `${HERE}rec/`;
mkdirSync(REC, { recursive: true });
const cfg = JSON.parse(readFileSync(`${HERE}video.config.json`, 'utf8'));
const data = Object.fromEntries(Object.entries(cfg.data).map(([k, p]) => [k, JSON.parse(readFileSync(`${HERE}${p}`, 'utf8'))]));

// ---- FACTS: every number below is read from a QA output file or from the engine itself. ----
const { soak, store, junie } = data;
const runs = soak.sessions;
const facts = {
  sessionSeconds: SESSION_MS / 1000,
  sessions: runs.length,
  walkAways: runs.filter(r => r.walkAway).length,
  errors: soak.errors.length,
  minutes: Math.round(soak.minutes),
  heapStartMB: runs[0].heapMB,
  heapEndMB: runs.at(-1).heapMB,
  junie1Sec: junie.runs[0].seconds,
  junie2Sec: junie.runs[1].seconds,
  junieTests: junie.runs.at(-1).testsPassing,
  storeSessions: store.sessions,
  storeMsPerSession: store.msPerSession,
  source: { soak: 'qa/booth-soak.json (qa/booth-soak.mjs, real Chrome, Xvfb)', store: 'qa/store-soak.json (web/soak.html)', sessionSeconds: 'web/src/engine.js SESSION_MS' },
};
// -------------------------------------------------------------------------------------------------------------------------------------

writeFileSync(`${REC}facts.json`, JSON.stringify(facts, null, 1));
copyFileSync(`${HERE}video.config.json`, `${REC}config.json`);
console.log(facts);

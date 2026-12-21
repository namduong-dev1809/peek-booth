import { buildSchedule, headPos, rng, scoreRun } from './engine.js';
import { openStore } from './store.js';

const store = await openStore('peek-soak', 'peek-soak');
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const elements = {
  input: document.querySelector('#sessions'),
  button: document.querySelector('#start'),
  status: document.querySelector('#status'),
  results: document.querySelector('#results'),
  json: document.querySelector('#json'),
};

function localDay(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function heapSize() {
  return Number.isFinite(performance.memory?.usedJSHeapSize) ? performance.memory.usedJSHeapSize : null;
}

function frame() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function randomOffset(random, max = 52) {
  const angle = random() * Math.PI * 2;
  const radius = Math.sqrt(random()) * max;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

function makeSession(index, day, at) {
  const random = rng(`peek-soak-${day}-${index}`);
  const events = buildSchedule(`peek-soak-${day}-${index}`);
  const shots = [];
  const aimAt = [];
  for (const event of events) {
    const head = headPos(event);
    if (event.kind === 'enemy') {
      const reaction = 150 + Math.floor(random() * 451);
      const offset = randomOffset(random);
      aimAt.push({ id: event.id, x: head.x + offset.x, y: head.y + offset.y });
      shots.push({ t: event.t + reaction, x: head.x + offset.x, y: head.y + offset.y });
    } else if (random() < 0.12) {
      const reaction = 150 + Math.floor(random() * 451);
      const offset = randomOffset(random, 18);
      shots.push({ t: event.t + reaction, x: head.x + offset.x, y: head.y + offset.y });
    }
  }
  const score = scoreRun(events, shots, aimAt);
  const name = Array.from({ length: 3 }, () => alphabet[Math.floor(random() * alphabet.length)]).join('');
  return {
    day,
    at,
    name,
    score: score.score,
    reactionMs: score.reactionMs,
    offsetPx: score.offsetPx,
    discipline: score.discipline,
    hits: score.hits,
    heads: score.heads,
    enemies: score.enemies,
    misses: score.misses,
    wrongShots: score.wrongShots,
    event: 'Soak test',
  };
}

function metric(label, value) {
  const card = document.createElement('div');
  card.className = 'metric';
  const name = document.createElement('span');
  name.textContent = label;
  const result = document.createElement('strong');
  result.textContent = value;
  card.append(name, result);
  return card;
}

async function runSoak() {
  const sessions = Number(elements.input.value);
  if (!Number.isSafeInteger(sessions) || sessions < 1) {
    elements.status.textContent = 'Enter a positive whole number of sessions.';
    return;
  }
  elements.button.disabled = true;
  elements.status.textContent = `Simulating ${sessions.toLocaleString()} sessions…`;
  elements.results.replaceChildren();
  elements.json.textContent = 'Running…';
  await frame();

  const before = heapSize();
  const started = performance.now();
  const day = localDay();
  const baseAt = Date.now();
  await store.clearDay(day);
  const batchSize = 50;
  let written = 0;
  for (let start = 0; start < sessions; start += batchSize) {
    const end = Math.min(start + batchSize, sessions);
    const batch = [];
    for (let index = start; index < end; index++) {
      batch.push(store.addRun(makeSession(index, day, baseAt + index)));
    }
    await Promise.all(batch);
    written = end;
    elements.status.textContent = `Simulating and storing ${written.toLocaleString()} / ${sessions.toLocaleString()} sessions…`;
    await frame();
  }
  const records = await store.runsForDay(day);
  const totalMs = performance.now() - started;
  const after = heapSize();
  const result = {
    sessions,
    totalMs: Number(totalMs.toFixed(2)),
    msPerSession: Number((totalMs / sessions).toFixed(3)),
    recordsInDb: records.length,
    heapBeforeBytes: before,
    heapAfterBytes: after,
  };
  window.soakResult = result;
  elements.status.textContent = 'Soak run complete.';
  elements.results.replaceChildren(
    metric('Sessions', result.sessions.toLocaleString()),
    metric('Total time', `${result.totalMs.toLocaleString()} ms`),
    metric('Per session', `${result.msPerSession.toLocaleString()} ms`),
    metric('Records in DB', result.recordsInDb.toLocaleString()),
    metric('Heap before', before === null ? 'Unavailable' : `${(before / 1048576).toFixed(1)} MB`),
    metric('Heap after', after === null ? 'Unavailable' : `${(after / 1048576).toFixed(1)} MB`),
  );
  elements.json.textContent = JSON.stringify(result, null, 2);
  elements.button.disabled = false;
}

elements.button.addEventListener('click', () => {
  runSoak().catch(error => {
    console.error(error);
    elements.status.textContent = `Soak run failed: ${error.message}`;
    elements.button.disabled = false;
  });
});

const requestedSessions = Number(new URLSearchParams(location.search).get('sessions'));
if (Number.isSafeInteger(requestedSessions) && requestedSessions > 0) elements.input.value = String(requestedSessions);
runSoak().catch(error => {
  console.error(error);
  elements.status.textContent = `Soak run failed: ${error.message}`;
  elements.button.disabled = false;
});
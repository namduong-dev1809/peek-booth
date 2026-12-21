import { openStore } from './store.js';
import { ordered, runsToCsv } from './csv.js';

const DEFAULT_EVENT = 'Cloud9 booth';
const svgNS = 'http://www.w3.org/2000/svg';
const store = await openStore();
const elements = {
  title: document.querySelector('#event-name'),
  today: document.querySelector('#today'),
  count: document.querySelector('#run-count'),
  tableWrap: document.querySelector('#table-wrap'),
  table: document.querySelector('#leaderboard'),
  chartWrap: document.querySelector('#chart-wrap'),
  scatter: document.querySelector('#scatter'),
  operator: document.querySelector('#operator'),
  eventInput: document.querySelector('#event-input'),
};
let pulseId = null;
let pulseTimer;

function localDay(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatMetric(value, digits = 0) {
  return value === null || !Number.isFinite(value)
    ? '—'
    : new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(value);
}

function element(name, className, text) {
  const node = document.createElement(name);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgElement(name, attrs = {}) {
  const node = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function renderTable(runs) {
  elements.table.replaceChildren();
  const top = ordered(runs).slice(0, 10);
  for (const [index, run] of top.entries()) {
    const row = document.createElement('tr');
    const values = [
      ['rank', String(index + 1)],
      ['initials', run.name],
      ['score', formatMetric(run.score)],
      ['', run.reactionMs === null ? '—' : `${formatMetric(run.reactionMs)} ms`],
      ['discipline', `${formatMetric(run.discipline * 100)}%`],
    ];
    for (const [className, text] of values) {
      const cell = element('td', className, text);
      row.append(cell);
    }
    elements.table.append(row);
  }
}

function renderScatter(runs) {
  const svg = elements.scatter;
  svg.replaceChildren();
  const left = 112, right = 938, top = 60, bottom = 555;
  const finiteReactions = runs.map(run => run.reactionMs).filter(Number.isFinite);
  const finiteOffsets = runs.map(run => run.offsetPx).filter(Number.isFinite);
  const xMax = Math.max(1000, Math.ceil((Math.max(...finiteReactions, 0) * 1.1) / 100) * 100);
  const yMax = Math.max(100, Math.ceil((Math.max(...finiteOffsets, 0) * 1.1) / 50) * 50);
  const x = value => left + (value / xMax) * (right - left);
  const y = value => bottom - (value / yMax) * (bottom - top);

  for (let tick = 0; tick <= 4; tick++) {
    const px = left + (right - left) * tick / 4;
    const py = top + (bottom - top) * tick / 4;
    svg.append(svgElement('line', { x1: px, y1: top, x2: px, y2: bottom, class: 'gridline' }));
    svg.append(svgElement('line', { x1: left, y1: py, x2: right, y2: py, class: 'gridline' }));
    const xTick = svgElement('text', { x: px, y: bottom + 36, class: 'tick', 'text-anchor': 'middle' });
    xTick.textContent = String(Math.round(xMax * tick / 4));
    svg.append(xTick);
    const yTick = svgElement('text', { x: left - 15, y: py + 8, class: 'tick', 'text-anchor': 'end' });
    yTick.textContent = String(Math.round(yMax * (4 - tick) / 4));
    svg.append(yTick);
  }
  svg.append(svgElement('line', { x1: left, y1: top, x2: left, y2: bottom, class: 'axis' }));
  svg.append(svgElement('line', { x1: left, y1: bottom, x2: right, y2: bottom, class: 'axis' }));
  const xLabel = svgElement('text', { x: (left + right) / 2, y: 645, class: 'axis-label', 'text-anchor': 'middle' });
  xLabel.textContent = 'Median reaction (ms) · faster is left';
  svg.append(xLabel);
  const yLabel = svgElement('text', { x: 28, y: (top + bottom) / 2, class: 'axis-label', 'text-anchor': 'middle', transform: `rotate(-90 28 ${(top + bottom) / 2})` });
  yLabel.textContent = 'Crosshair offset (px) · lower is better';
  svg.append(yLabel);

  const ranked = ordered(runs);
  const best = ranked[0];
  for (const run of runs) {
    const reaction = Number.isFinite(run.reactionMs) ? run.reactionMs : xMax;
    const offset = Number.isFinite(run.offsetPx) ? run.offsetPx : yMax;
    const isBest = run.id === best?.id;
    const circle = svgElement('circle', {
      cx: x(Math.min(reaction, xMax)),
      cy: y(Math.min(offset, yMax)),
      r: isBest ? 10 : 7,
      class: `dot${isBest ? ' top' : ''}${run.id === pulseId ? ' pulse' : ''}`,
    });
    const title = svgElement('title');
    title.textContent = `${run.name}: ${formatMetric(run.reactionMs)} ms reaction, ${formatMetric(run.offsetPx)} px offset${isBest ? ', today\'s #1' : ''}`;
    circle.append(title);
    svg.append(circle);
    if (isBest) {
      const label = svgElement('text', { x: Math.min(x(reaction) + 15, right - 90), y: Math.max(y(offset) - 13, top + 24), class: 'dot-label' });
      label.textContent = `#1 ${run.name}`;
      svg.append(label);
    }
  }
}

async function refresh() {
  const day = localDay();
  const [runs, eventName] = await Promise.all([
    store.runsForDay(day),
    store.getSetting('eventName'),
  ]);
  elements.today.dateTime = day;
  elements.today.textContent = new Intl.DateTimeFormat(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  }).format(new Date(`${day}T00:00:00`));
  elements.title.textContent = typeof eventName === 'string' && eventName.trim() ? eventName : DEFAULT_EVENT;
  elements.count.textContent = formatMetric(runs.length);
  elements.eventInput.value = elements.title.textContent;
  const empty = runs.length === 0;
  elements.tableWrap.classList.toggle('empty', empty);
  document.querySelector('#empty-state').classList.toggle('visible', empty);
  elements.chartWrap.classList.toggle('empty', empty);
  renderTable(runs);
  renderScatter(runs);
}

function setOperatorVisibility(show) {
  elements.operator.hidden = !show;
}

elements.operator.hidden = !new URLSearchParams(location.search).has('operator')
  || new URLSearchParams(location.search).get('operator') !== '1';
document.addEventListener('keydown', event => {
  if (event.key.toLowerCase() !== 'o' || event.altKey || event.ctrlKey || event.metaKey) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  setOperatorVisibility(elements.operator.hidden);
});

document.querySelector('#save-event').addEventListener('click', async () => {
  await store.setSetting('eventName', elements.eventInput.value.trim() || DEFAULT_EVENT);
  await refresh();
});

document.querySelector('#clear-board').addEventListener('click', async () => {
  const day = localDay();
  if (!window.confirm(`Clear all ${new Intl.DateTimeFormat().format(new Date(`${day}T00:00:00`))} runs from this board?`)) return;
  await store.clearDay(day);
  pulseId = null;
  await refresh();
});

document.querySelector('#export-csv').addEventListener('click', async () => {
  const day = localDay();
  const runs = await store.runsForDay(day);
  const url = URL.createObjectURL(new Blob([runsToCsv(runs)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `peek-${day}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
});

store.subscribe(message => {
  if (message?.type === 'run' && message.run?.day === localDay()) {
    pulseId = message.run.id;
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => {
      pulseId = null;
      refresh().catch(showError);
    }, 3000);
  }
  refresh().catch(showError);
});

function showError(error) {
  console.error(error);
  document.querySelector('#leaderboard-heading').textContent = 'Board unavailable';
  elements.tableWrap.classList.add('empty');
  elements.chartWrap.classList.add('empty');
  document.querySelector('#empty-state').classList.add('visible');
  document.querySelector('#empty-state strong').textContent = 'Could not load today’s runs';
  document.querySelector('#empty-state span').textContent = error.message || 'Check this browser’s local storage permissions.';
}

refresh().catch(showError);
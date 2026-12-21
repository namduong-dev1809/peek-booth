export function ordered(runs) {
  const reaction = value => value === null ? Infinity : value;
  return [...runs].sort((a, b) =>
    b.score - a.score
    || reaction(a.reactionMs) - reaction(b.reactionMs)
    || a.at - b.at,
  );
}

function csvField(value) {
  if (value === null || value === undefined) return '';
  const field = String(value);
  return /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
}

export function runsToCsv(runs) {
  const columns = ['rank', 'name', 'score', 'reactionMs', 'offsetPx', 'disciplinePct', 'hits', 'enemies', 'heads', 'wrongShots', 'at'];
  const rows = ordered(runs).map((run, index) => [
    index + 1,
    run.name,
    run.score,
    run.reactionMs,
    run.offsetPx,
    run.discipline == null ? null : run.discipline * 100,
    run.hits,
    run.enemies,
    run.heads,
    run.wrongShots,
    new Date(run.at).toISOString(),
  ]);
  return [columns, ...rows].map(row => row.map(csvField).join(',')).join('\r\n');
}
// Placeholder clips so Remotion renders before any real recording: ffmpeg testsrc + a fake events file with one rect per scene "rects" name.
// Usage: node placeholder.mjs   (skips scenes that already have rec/scene-<id>.mp4)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const HERE = new URL('./', import.meta.url).pathname;
const cfg = JSON.parse(readFileSync(`${HERE}video.config.json`, 'utf8'));
const [W, H] = cfg.size;
for (const s of cfg.scenes.filter(s => s.type === 'LIVE')) {
  const mp4 = `${HERE}rec/scene-${s.id}.mp4`;
  if (existsSync(mp4)) continue;
  const w = JSON.parse(readFileSync(`${HERE}rec/words-${s.id}.json`, 'utf8'));
  const length = w.at(-1).t + w.at(-1).d + (s.tail ?? cfg.tail ?? 0.6);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${W}x${H}:rate=30:duration=${length.toFixed(2)}`, '-pix_fmt', 'yuv420p', mp4]);
  const rects = Object.fromEntries(Object.keys(s.rects ?? {}).map(k => [k, [Math.round(W * 0.3), Math.round(H * 0.3), Math.round(W * 0.35), Math.round(H * 0.3)]]));
  writeFileSync(`${HERE}rec/events-${s.id}.json`, JSON.stringify({ lag: 0, length, width: W, height: H, events: [{ t: 0, type: 'rects', rects }] }));
  console.log('placeholder', s.id);
}

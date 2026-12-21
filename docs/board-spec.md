# Spec: run store + booth leaderboard screen (owner: Junie)

Context: "Peek" is a 60-second corner-peek reaction drill for a Cloud9 event booth (Cloud9 x JetBrains hackathon, Category 3).
The game page (`web/index.html`, `web/src/game.js`, owned by Claude) runs on the player monitor. The leaderboard runs on a
second monitor of the SAME computer, in a second browser window of the same origin. No server, no Wi-Fi: everything is local.
Pure game logic is in `web/src/engine.js` (do not change it; read it for `scoreRun()` fields and `dailySeed()`).

## 1. `web/src/store.js` (ES module, browser only)
- IndexedDB database `peek`, object store `runs`, keyPath `id`, autoIncrement, index on `day`.
- A run record: `{ id, day: 'YYYY-MM-DD' (local date), at: epoch ms, name: 3 uppercase letters, score, reactionMs, offsetPx, discipline (0..1), hits, heads, enemies, misses, wrongShots, event: string }`.
- `addRun(run) -> Promise<record with id>`: validate (name /^[A-Z]{3}$/, numbers finite or null), write, then post `{type:'run', run}` on BroadcastChannel `peek-board`.
- `runsForDay(day) -> Promise<record[]>`.
- `clearDay(day) -> Promise<number deleted>` then post `{type:'clear', day}`.
- `getSetting(key)` / `setSetting(key, value)` in a second store `settings` (used for `eventName`); post `{type:'settings'}` on change.
- `subscribe(fn) -> unsubscribe`: listener for the channel messages.
- `rankOf(runs, run)`: 1-based rank by score desc, ties broken by lower reactionMs, then earlier `at`.
- Optional DB name argument so tests/soak can use a separate DB (`openStore(dbName = 'peek')` returning the API above is fine).

## 2. `web/board.html` + `web/src/board.js` (the second screen)
- Full-screen 1920x1080 layout, readable from 3 m: dark background, large type (min 32px labels, 64px+ for #1 score).
- Left: today's Top 10 table (rank, initials, score, reaction ms, discipline %).
- Right: scatter plot (canvas or SVG): x = median reaction ms, y = crosshair offset px (lower-left = best), one dot per run today. Today's #1 is highlighted and labelled. The newest run pulses for 3 s when it arrives.
- Header: event name (from settings, default "Cloud9 booth"), today's date, number of runs today.
- Live: updates instantly from BroadcastChannel; on load reads IndexedDB. Must survive reloads and offline.
- Empty state (no runs today): a clear call to action ("Be the first on the board"), never fake or sample dots.
- Operator panel: hidden until `?operator=1` or pressing `O`; can set event name and clear today's board (confirm dialog). 
- No external fonts/CDNs (must work offline).

## 3. Soak harness `web/soak.html` + `web/src/soak.js`
- Simulates N booth sessions (default 1000) end to end through the real `engine.js` (`buildSchedule`, `scoreRun`) with scripted shots (random reaction 150-600 ms, random aim offset, some wrong shots), writing to a SEPARATE DB name `peek-soak` (never the real `peek` DB) and broadcasting on a separate channel `peek-soak`.
- Reports on the page and as JSON in `window.soakResult`: sessions, total ms, ms per session, records in DB, `performance.memory.usedJSHeapSize` before/after if available.

## 4. Tests `test/store.test.js`
- Node test for `rankOf` and record validation (pure functions; export them so Node can import without IndexedDB).

Constraints: plain ES modules, no build step, no dependencies, no frameworks. Keep code small and readable. Do not edit engine.js, game.js, index.html. Do not commit.

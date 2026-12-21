# How Peek was built with JetBrains tools

Peek is a 60-second booth game plus a second-screen leaderboard that works with no network. This page covers only the work done with JetBrains tools (Junie CLI and WebStorm). Each claim points to a commit or file you can check. Other assistants also helped on this project; their work is not counted here.

## The split

| Part | Who wrote it | Where |
|---|---|---|
| Rules, spawn schedule, scoring (`engine.js`) | written by hand | `web/src/engine.js`, `test/engine.test.js` |
| Spec for the storage layer and the booth screen | written by hand, as the task for Junie | `docs/board-spec.md` |
| **Run store (IndexedDB + BroadcastChannel), booth leaderboard screen, operator panel, soak harness, store tests** | **Junie CLI** | `web/src/store.js`, `web/board.html`, `web/src/board.js`, `web/soak.html`, `web/src/soak.js`, `test/store.test.js` |
| **CSV export for booth staff, table header fix, CSV tests** | **Junie CLI** | `web/src/csv.js`, `test/csv.test.js`, changes in `board.js` / `board.html` |
| Code inspection of the whole project | **WebStorm inspections** (`inspect.sh`) | `.idea/inspectionProfiles/Project_Default.xml`, findings below |
| Game page, renderer, booth state machine | written by hand | `web/src/game.js` |

Files created by Junie make up about 870 of the 1,617 lines in `web/` and `test/`.

## Junie run 1: the storage layer and the second screen

**Input.** A one-page spec (`docs/board-spec.md`). It fixed the database name, the record shape, the exported functions the game already calls (`addRun`, `runsForDay`, `rankOf`, `subscribe`), the board layout for a 1920x1080 screen read from 3 m away, and one rule: the soak harness must write to its own database so test runs never show on the real board.

**What Junie did.** It read the spec and the engine, then created:

- `store.js`: IndexedDB stores for runs and settings, validation of every record before it is written, a ranking function, and a BroadcastChannel message after each write so the second window updates without polling.
- `board.html` / `board.js`: today's top 10, a live scatter plot of reaction time against crosshair offset, a pulse on the newest dot, empty and error states, and a hidden operator panel (press O) to rename the event and clear the day.
- `soak.html` / `soak.js`: plays generated sessions through the real engine and writes them to the separate `peek-soak` database.
- `test/store.test.js`: ranking and validation tests.

It ran the tests itself (11 passed) and checked syntax before it finished. Wall time 3 min 15 s, 40 model calls, free tier.

**What we changed after review.** The board mark was changed to a neutral letter, and a favicon was added. A later code review of the whole project asked for one change in Junie's `store.js`: the shared connection cached a failed open forever, so one blocked open broke every later save. It now retries, and it reopens if the browser closes the database. Everything else Junie wrote stayed as it was. Commit: "Run store, booth leaderboard screen and soak harness".

## Junie run 2: a tool for booth staff

At the end of a day, booth staff will want the results in a file they can pass on. The second task asked Junie for an "Export today (CSV)" button in the operator panel. The rows had to be in the same order as the board, null metrics had to be empty cells, and fields had to be escaped per RFC 4180. The same task asked it to fix the crowded table header.

Junie pulled the board's sort function out into `csv.js` so the board and the export share one ordering. Before this there was one copy, inside `board.js`. It added `test/csv.test.js` covering ordering, empty metrics, and a name with a comma and a quote. It widened the reaction and discipline columns. All 13 tests passed. Wall time 1 min 28 s, 37 model calls. Commit: "Board: CSV export of today's ranked runs for booth staff, roomier table header".

## Project rules for Junie

`.junie/guidelines.md` holds the house rules Junie reads before a task: no build step or new dependencies, scoring only in `engine.js`, no fake runs on the real board, and minimum text sizes for a booth screen.

## WebStorm inspections

We ran WebStorm 2026.3's code inspection headless over the whole project (`inspect.sh`). In `web/` and `test/` it reported:

- an unused import (`TARGET`) and an unused parameter in `game.js`: removed;
- a service-worker registration whose promise was ignored: the error is now caught, so a browser without SW support still runs the game;
- `Promise returned from save is ignored` in the keyboard path: kept on purpose, because the save path handles its own errors and shows them on the result card;
- 15 "unused CSS selector" warnings in `board.html`: false positives, since `board.js` sets those class names at runtime. They are switched off in the shared project profile (`.idea/inspectionProfiles/Project_Default.xml`), with a comment saying why.

The shared run configurations in `.idea/runConfigurations/` start the local server, open the judge split view, and run `npm test`.

## What we would do differently

Junie worked best from a written spec with exact names and one hard rule per concern. The first run plugged into the game with no changes, and we think that is because the spec named every function the game would call. The one fix it needed later was a failure case the spec never mentioned (a database open that fails once), so next time the spec will list failure cases too. Next time we would write `.junie/guidelines.md` before the first task, not before the second.

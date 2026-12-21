# Devpost draft: Peek (Cloud9 x JetBrains 2026, Category 3: Event Mini Game)

<!-- Internal: soak numbers from qa/booth-soak.json, store from qa/store-soak.json, timings from web/src/engine.js. Remove before pasting. -->

**Name:** Peek
**Tagline (<=200 chars):** A 60-second angle-holding drill for an esports booth. It measures real reaction time, crosshair placement and trigger discipline, with a live second-screen leaderboard that needs no Wi-Fi.

## Above the fold

![Peek gameplay](https://github.com/namduong-dev1809/peek-booth/raw/main/docs/img/1-play.png)

**Play:** https://namduong-dev1809.github.io/peek-booth/ · **Judge split view (game + second screen in one window):** https://namduong-dev1809.github.io/peek-booth/?split · **Code (MIT):** https://github.com/namduong-dev1809/peek-booth · **Video:** https://youtu.be/pt1_cyl0cvk

Mouse only. Click to play, 60 seconds, then type three letters with the mouse. Open `board.html` in a second window (or use `?split`) and watch your run land on the board the moment you save.

## Inspiration

A booth game gets one shot at each person in the line. It has to explain itself in a glance, finish fast, reset itself when someone walks off, and give the next person a reason to try. The brief asked for real gamer skill and a local leaderboard on a second screen that works without Wi-Fi. So we built one drill, measured properly, with a board that runs entirely in the browser and keeps going when the venue Wi-Fi does not.

Holding an angle is something every tactical-shooter player knows. You pre-aim where a head will appear, react when it does, and do not shoot what you should not. Each part of that can be measured.

## What it does

1. **One 60-second run in three 20-second phases**. Phase 1: enemies peek from five cover edges. Phase 2: holograms that look like enemies flicker out after a few hundred milliseconds; hold fire. Phase 3: crossfire, where teammates walk across your line between enemy peeks.
   All art is drawn in code on a Canvas (walls, crates, figures with visors, a perspective floor), and every sound is a WebAudio blip synthesized at runtime, so there are no third-party assets. A headshot gets a gold ring and a high chime; a wrong shot flashes the screen edge red with a low buzz.
2. **Three skill numbers next to the score.**
   - **Reaction:** median time on hits, from the frame the target was first drawn to your click's event time.
   - **Crosshair offset:** how far your crosshair sat from the head at the first frame the target was visible. That is your pre-aim.
   - **Discipline:** the share of holograms and teammates you held fire on.
   The score combines them, but the card shows each one, so a player knows what to practice.
   ![Result card and second screen in the judge split view](https://github.com/namduong-dev1809/peek-booth/raw/main/docs/img/3-result-split.png)
3. **Initials with the mouse.** An on-screen keyboard, so the booth needs no keyboard on the table.
4. **Second screen, live and offline.** `board.html` shows today's top 10 and a scatter plot of every run today (reaction against offset), with the newest dot pulsing. Runs are stored in IndexedDB, and the board hears about each new run over a BroadcastChannel. After the first load a service worker serves everything, so the booth works with the network unplugged.
5. **Booth-ready.**
   - An attract loop with a demo target and today's top 3.
   - A walk-away rule: 20 seconds with no input on the result card saves the run as "FAN" and resets. A run where nobody fired a shot is not saved.
   - A double-click guard so nobody skips the rank card.
   - The frame loop reschedules itself before drawing, so one bad frame cannot freeze an unattended screen.
   ![Second screen with operator panel](https://github.com/namduong-dev1809/peek-booth/raw/main/docs/img/4-board.png)
6. **Operator panel.** Press O on the board to rename the event, clear the day, or export today's ranking as a CSV file.
7. **Same run for everyone today.** The spawn schedule comes from a seed made from the local date, so today's players face the same peeks and the board is fair.

## How we built it

- **Stack:** plain JavaScript ES modules, Canvas 2D, IndexedDB, BroadcastChannel, a service worker. No framework, no build step, no backend. Hosted on GitHub Pages.
- **`engine.js`** holds every rule: a seeded PRNG (mulberry32), the schedule builder, hit tests and `scoreRun()`. The game page only renders and collects input, so the scoring is unit-tested in Node (`npm test`: 6 engine tests, plus 7 for the store and the CSV export).
- **Timing:** stimulus time is the `requestAnimationFrame` timestamp of the first frame that draws the target. Response time is `pointerdown.timeStamp`. Both use the same clock. The error is one frame (about 17 ms at 60 Hz), and the card says "median, hits only".
- **JetBrains tools:**
  - **Junie CLI** built the run store (IndexedDB plus BroadcastChannel), the leaderboard screen with its operator panel, the soak harness, and later the CSV export, each from a written spec.
  - **WebStorm 2026.3** code inspection (run headless with `inspect.sh`) flagged an unused import and an unhandled service-worker promise, which we fixed.
  - The shared inspection profile, run configurations and `.junie/guidelines.md` are committed.
  - The full story with commit links is in [AI_SHOWCASE.md](https://github.com/namduong-dev1809/peek-booth/blob/main/AI_SHOWCASE.md). Run stats: [qa/junie-runs.json](https://github.com/namduong-dev1809/peek-booth/blob/main/qa/junie-runs.json).

## Booth test: 25 sessions without a reload

`qa/booth-soak.mjs` checks the booth claims. It drives the real game page in real Chrome (headful, under Xvfb). It plays 25 sessions back to back without a reload. In 13 of them the player types initials. In the other 12 the player walks away, and the idle timer has to save and reset on its own.

| Measure | Result | Source |
|---|---|---|
| Sessions without reload | 25 (31 min) | [qa/booth-soak.json](https://github.com/namduong-dev1809/peek-booth/blob/main/qa/booth-soak.json) |
| Walk-aways that saved and reset by themselves | 12 of 12 | [qa/booth-soak.json](https://github.com/namduong-dev1809/peek-booth/blob/main/qa/booth-soak.json) |
| JS heap after GC, first → last session | 1.71 → 3.35 MB | [qa/booth-soak.json](https://github.com/namduong-dev1809/peek-booth/blob/main/qa/booth-soak.json) |
| Median frame time | 16.7 ms (60 fps); 51 of 91,970 frames over 50 ms | [qa/booth-soak.json](https://github.com/namduong-dev1809/peek-booth/blob/main/qa/booth-soak.json) |
| Console errors | 0 | [qa/booth-soak.json](https://github.com/namduong-dev1809/peek-booth/blob/main/qa/booth-soak.json) |
| 1,000 generated runs into the store (separate DB) | 0.636 ms per run | [qa/store-soak.json](https://github.com/namduong-dev1809/peek-booth/blob/main/qa/store-soak.json) |

The first version of this soak found a real bug. When a player walked away, the reset could clear the finished run while its database write was still in flight, and that threw an error. It is fixed, and the soak above runs on the fixed code.

## Challenges

- **Fair timing in a browser.** We tried a fixed 150 ms scripted click in a spike and measured 154 to 165 ms ([spike/RESULTS.md](https://github.com/namduong-dev1809/peek-booth/blob/main/spike/RESULTS.md)). That confirmed the frame-time-to-event-time method was right to within about a frame. Headless Chrome distorted the numbers, so all timing tests run headful.
- **"Booth-ready" is easy to claim.** The soak script and a code review found five booth problems we would not have seen by playing once. Examples: the idle timer counted from the last mouse move, so an idle player could skip the initials screen, and the attract screen re-ranked every run on every frame.
- **Two windows, no server.** BroadcastChannel and IndexedDB both need the same origin and the same browser profile. That is the normal booth setup: one PC with two monitors. Different PCs would need a small local server, which we left out on purpose.

## Accomplishments that we're proud of

- The second screen works with the network unplugged, which is what the brief asked for.
- Each number on the result card traces to one function in `engine.js` with a unit test.
- 25 back-to-back sessions with 0 errors, including 12 abandoned runs that saved and reset by themselves.

## What we learned

- A written spec with exact function names let Junie build a whole module that plugged into the game unchanged. The one later fix was a failure case the spec did not mention.
- Measuring the booth (soak plus review) found more bugs than playing it did.

## What's next

- A LAN mode for two PCs (a tiny local relay) for booths that cannot run both screens from one machine.
- Per-event seeds, so a tournament day can run a "same peeks for everyone" bracket.
- Calibrating against display latency at a real booth monitor. We can only measure the browser side.

## Built with

javascript, html5-canvas, indexeddb, broadcastchannel, service-worker, pwa, webstorm, junie, github-pages, node-test-runner, playwright

## Methodology write-up (form field)

We started from the brief's "next level" items (real gamer skill, local second-screen leaderboard, booth-ready). We picked one mechanic that maps to a measurable skill, then wrote the rules engine and its tests first. We proved the riskiest parts in a one-hour spike: two-window sync, offline reload, and timing accuracy in real Chrome. The storage layer and board went to Junie as a written spec. After the full loop worked we deployed, then added a scripted booth soak and a code review, fixed what they found, and polished the visuals last.

## Tooling explanation (form field)

- **WebStorm 2026.3:** code inspection was run headless (`inspect.sh`) over the whole project, and its findings were fixed or suppressed with a reason in the shared profile. Run configurations (local server, judge split view, `npm test`) are committed in `.idea/`.
- **Junie CLI (free tier):** given two task specs.
  - Run 1 produced `store.js`, `board.html`/`board.js`, `soak.html`/`soak.js` and `test/store.test.js`.
  - Run 2 added the CSV export, `csv.js` with tests, and the header fix.
  - Junie ran the test suite itself both times. House rules are in `.junie/guidelines.md`.
- **Other:** Node's built-in test runner, Playwright (QA and the booth soak), GitHub Pages. Other AI assistants were used for parts of the code, the review and this write-up. `AI_SHOWCASE.md` lists exactly which files Junie wrote.

## Bonus: Best AI-Powered Workflow Story

URL: https://github.com/namduong-dev1809/peek-booth/blob/main/AI_SHOWCASE.md

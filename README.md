# Peek

A 60-second angle-holding drill for an esports event booth. Hold the angle, flick to heads as they peek, and do not shoot the decoys or your teammates.

- **Play:** https://namduong-dev1809.github.io/peek-booth/
- **Second screen (live booth leaderboard):** https://namduong-dev1809.github.io/peek-booth/board.html
- **Judge split view (game + board in one window):** https://namduong-dev1809.github.io/peek-booth/?split
- **Demo video (1:46):** https://youtu.be/pt1_cyl0cvk
- **How it was built with Junie and WebStorm:** [AI_SHOWCASE.md](AI_SHOWCASE.md)

Mouse only. No install, no account, no network needed after the first load (service worker + IndexedDB). Open the game and the board in two windows of the same browser and the board updates live after every run (BroadcastChannel).

## Booth test

`qa/booth-soak.mjs` plays 25 sessions back to back on the real game page in real Chrome, without a reload. The player walks away from 12 of them, so the idle timer has to save and reset by itself. Results are in `qa/booth-soak.json`: 0 console errors, 25 runs in the database, median frame 16.7 ms, JS heap 1.71 MB after the first session and 3.35 MB after the last. `qa/store-soak.mjs` writes 1,000 generated runs through `web/soak.html` into a separate database (`qa/store-soak.json`: 0.636 ms per run).

## Controls

Mouse only: click to start, shoot red, hold fire on holograms (dashed cyan) and teammates (blue). On the result card, click letters then OK. On the board, press O for operator tools (event name, clear today, export CSV). F toggles fullscreen.

## Run locally

```bash
python3 -m http.server 8795 --directory web
npm test
```

## License

MIT

# Peek

A 60-second angle-holding drill for an esports event booth. Hold the angle, flick to heads as they peek, and do not shoot the decoys or your teammates.

- **Play:** https://namduong-dev1809.github.io/peek-booth/
- **Second screen (live booth leaderboard):** https://namduong-dev1809.github.io/peek-booth/board.html
- **Judge split view (game + board in one window):** https://namduong-dev1809.github.io/peek-booth/?split

Mouse only. No install, no account, no network needed after the first load (service worker + IndexedDB). Open the game and the board in two windows of the same browser and the board updates live after every run (BroadcastChannel).

## Run locally

```bash
python3 -m http.server 8795 --directory web
npm test
```

## License

MIT

# Junie guidelines for Peek

- Plain ES modules in `web/src/`, no build step, no new dependencies, no frameworks.
- Rules and scoring live only in `web/src/engine.js`. Storage lives only in `web/src/store.js` (IndexedDB `peek`, BroadcastChannel `peek-board`). Do not change the stored record shape.
- The board (`web/board.html`, `web/src/board.js`) must work offline and fit a 1920x1080 screen read from 3 m away: body text >= 22 px, headline numbers >= 40 px.
- Never show sample or fake runs on the real board. Test data goes to the `peek-soak` database only.
- Tests: Node's built-in runner, `npm test` (`node --test test/*.test.js`). Pure logic goes in a small module so it can be tested without a browser.
- Keep functions short, name things plainly, comment only the why.

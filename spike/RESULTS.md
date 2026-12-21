# Spike results (20 Dec 2026, `spike/test.mjs`, real Chrome headful under Xvfb)

- Two windows, same origin: the second window received the BroadcastChannel message and read the new IndexedDB row.
- Network cut + reload: the service worker served the page from cache; IndexedDB data was intact.
- 1,000 writes: the second window received all 1,001 messages and saw 1,001 rows; JS heap 4.0 MB before, 4.4 MB after.
- Timing: stimulus = rAF timestamp of the first frame that drew the target, response = `pointerdown.timeStamp`. A scripted click sent 150 ms after the target appeared measured 153.9 / 156.4 / 164.6 ms (min / median / max). The extra time is the automation (CDP) overhead. Expected error: one frame (about 16.7 ms at 60 Hz).

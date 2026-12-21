// Runs web/soak.html (1000 generated sessions through the real engine into the separate peek-soak DB)
// in real Chrome and saves its result object to qa/store-soak.json. Usage: DISPLAY=:94 node qa/store-soak.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: false, args: ['--enable-precise-memory-info'] });
const p = await b.newPage();
const errors = []; p.on('pageerror', e => errors.push(e.message));
await p.goto((process.env.URL || 'http://localhost:8795/') + 'soak.html?sessions=1000');
const result = await p.waitForFunction(() => window.soakResult, null, { timeout: 120000 }).then(h => h.jsonValue());
fs.writeFileSync('qa/store-soak.json', JSON.stringify({ ...result, errors, browser: b.version(), at: new Date().toISOString() }, null, 1));
console.log(result, errors);
await b.close();

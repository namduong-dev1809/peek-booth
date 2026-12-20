import { chromium } from 'playwright-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root=new URL('./site/',import.meta.url).pathname;
const srv=http.createServer((q,r)=>{const f=path.join(root,q.url.split('?')[0]==='/'?'index.html':q.url.split('?')[0]);fs.readFile(f,(e,b)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':'text/html'});r.end(b)})}).listen(8791);
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:false});
const ctx=await b.newContext();
const A=await ctx.newPage(), B=await ctx.newPage();
const url='http://localhost:8791/';
await A.goto(url); await A.waitForFunction(()=>navigator.serviceWorker.controller||navigator.serviceWorker.ready.then(()=>true));
await B.goto(url); await B.waitForSelector('#log:has-text("ready")');
// 1) cross-window sync
await A.evaluate(()=>addRun({name:'AAA',ms:231,px:12}));
await B.waitForFunction(()=>window.__got.length===1);
const fromB=await B.evaluate(()=>allRuns());
console.log('sync: B got message', JSON.stringify(await B.evaluate(()=>window.__got[0].run)), 'B reads IDB rows', fromB.length);
// 2) offline reload from SW cache, data persists
await ctx.setOffline(true); srv.close();
await A.reload(); await A.waitForSelector('#log:has-text("ready")');
console.log('offline reload ok; rows after reload', (await A.evaluate(()=>allRuns())).length);
// 3) soak: 1000 writes, check heap
const h0=await A.evaluate(()=>performance.memory?.usedJSHeapSize);
await A.evaluate(async()=>{for(let i=0;i<1000;i++)await addRun({name:'S'+i,ms:200+i%100,px:i%30})});
await B.waitForFunction(()=>window.__got.length>=1001,null,{timeout:60000});
const h1=await A.evaluate(()=>performance.memory?.usedJSHeapSize);
console.log('soak: B messages', await B.evaluate(()=>window.__got.length),'rows', (await B.evaluate(()=>allRuns())).length,'heapA MB', (h0/1e6).toFixed(1),'->',(h1/1e6).toFixed(1));
// 4) timing pipeline: programmatic click N ms after stimulus frame
const rts=[];
for(let i=0;i<20;i++){await A.evaluate(()=>showTarget()); await A.waitForFunction(()=>window.__stim!=null); const t0=Date.now(); await A.waitForTimeout(150); {const bb=await A.locator('#c').boundingBox(); await A.mouse.click(bb.x+200,bb.y+150);} await A.waitForFunction(()=>window.__stim==null);}
const rt=await A.evaluate(()=>window.__rt);
const s=[...rt].sort((a,b)=>a-b); console.log('timing: injected ~150ms wait (+CDP overhead); measured min/med/max', s[0].toFixed(1), s[10].toFixed(1), s.at(-1).toFixed(1));
await b.close();

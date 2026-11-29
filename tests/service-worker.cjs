'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright-core');
const {browserContext, startSite} = require('./local-fixture.cjs');

async function check() {
  const site = await startSite();
  const browser = await chromium.launch({executablePath:process.env.BIG_MINDS_CHROMIUM});
  try {
    const context = await browserContext(browser, {width:820,height:1180}, {serviceWorkers:'allow'});
    const page = await context.newPage();
    // A same-origin document without automatic registration lets us seed an old version.
    await page.goto(site.base + '/manifest.json');
    await page.evaluate(async () => {
      const old = await caches.open('bigminds-cache-v6');
      await old.put('/module.html', new Response('old shell'));
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const cachesAfterInstall = await page.evaluate(async () => {
      const keys = await caches.keys();
      const current = keys.find(k=>k.startsWith('bigminds-shell-'));
      const files = await (await caches.open(current)).keys();
      return {keys, paths:files.map(request=>new URL(request.url).pathname)};
    });
    assert.ok(!cachesAfterInstall.keys.includes('bigminds-cache-v6'));
    assert.ok(cachesAfterInstall.paths.includes('/module.html'));
    assert.ok(cachesAfterInstall.paths.includes('/js/mentorshipData.js'));
    assert.ok(!cachesAfterInstall.paths.some(p=>p.startsWith('/content/')));
    console.log('PASS previous service worker cache removed; current shell installed without media');

    const contentRoot = path.resolve(__dirname,'../content');
    const files = await fs.readdir(contentRoot,{recursive:true});
    const media = files.find(file=>file.endsWith('.mp4')) || files.find(file=>file.endsWith('.pdf')) || files.find(file=>file.endsWith('.pptx'));
    assert.ok(media,'range fixture requires a genuine curriculum file');
    const url = '/content/'+media.split(path.sep).map(encodeURIComponent).join('/');
    const expected = (await fs.readFile(path.join(contentRoot,media))).subarray(5,27);
    const ranged = await page.evaluate(async url=>{
      const response = await fetch(url,{headers:{Range:'bytes=5-26'}});
      return {status:response.status,bytes:Array.from(new Uint8Array(await response.arrayBuffer())),
        cached:Boolean(await caches.match(url)),range:response.headers.get('content-range')};
    },url);
    assert.equal(ranged.status,206);
    assert.match(ranged.range,/^bytes 5-26\//);
    assert.deepEqual(Buffer.from(ranged.bytes),expected);
    assert.equal(ranged.cached,false);
    console.log('PASS genuine resource byte range matches source and bypasses cache: '+media);

    const stale = await page.evaluate(async () => {
      const key = (await caches.keys()).find(k=>k.startsWith('bigminds-shell-'));
      const cache = await caches.open(key);
      await cache.put('/module.html',new Response('old shell'));
      const fresh = await (await fetch('/module.html')).text();
      const cached = await (await cache.match('/module.html')).text();
      return fresh.includes('moduleWorkspace') && fresh===cached;
    });
    assert.equal(stale,true);
    await site.close();
    await page.goto(site.base+'/module.html?area=programming&stage=discover',{waitUntil:'domcontentloaded'});
    await page.locator('#moduleWorkspace h1').first().waitFor();
    assert.match(await page.locator('#moduleWorkspace h1').first().textContent(),/programming/i);
    console.log('PASS network-first shell refresh, followed by offline deep-link load with original query');
  } finally {
    await browser.close();
    await site.close();
  }
}
check().catch(error=>{console.error(error);process.exitCode=1;});

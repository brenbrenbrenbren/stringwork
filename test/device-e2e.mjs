import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, webkit } from 'playwright-core';
import { preview } from 'vite';

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const live = process.env.STRINGWORK_URL;
const safari = process.env.WEBKIT === '1';
const browser = await (safari ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
let interrupt = true;
let firstSampleRequests = 0;
const server = live ? null : await preview({
  base: '/stringwork/', preview: { port: 4195, host: '127.0.0.1' },
  plugins: [{
    name: 'interrupt-one-download',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url.endsWith('/audio/electric/40-mf-1.mp3')) firstSampleRequests++;
        if (interrupt && req.url.endsWith('/audio/picked/0-0.mp3')) {
          interrupt = false;
          return res.writeHead(503).end();
        }
        next();
      });
    },
  }],
});
const base = live || 'http://127.0.0.1:' + server.httpServer.address().port + '/stringwork/';
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
context.setDefaultTimeout(12000);
const errors = [];
context.on('request', req => { if (req.method() !== 'GET') errors.push(req.method() + ' ' + req.url()); });
context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
let page = await context.newPage();
const snapshot = async name => { if (out) await page.screenshot({ path: out + '/' + name + '.png' }); };
const tap = act => page.locator('[data-act="' + act + '"]').first().tap();
const count = n => page.locator('[data-act="open-takes"]').filter({ hasText: String(n) }).waitFor();
const click = selector => page.locator(selector).first().tap();
const clear = () => page.evaluate(() => { window.starts = []; });
const played = n => page.waitForFunction(n => window.starts.length >= n, n);
const record = async ms => {
  assert.ok(await page.evaluate(() => navigator.mediaDevices?.getUserMedia === window.fakeInput && !!window.fakeInput));
  await tap('record');
  await page.locator('.recording:has-text("Recording")').waitFor();
  await page.waitForTimeout(ms);
  await tap('record');
  await page.waitForFunction(() => document.querySelector('#toast')?.textContent.startsWith('Take saved'));
  await page.locator('.recording').waitFor({ state: 'hidden' });
};
const noOverflow = async () => assert.ok(await page.evaluate(() =>
  document.documentElement.scrollWidth <= innerWidth &&
  [...document.querySelectorAll('dialog[open]')].every(d => d.scrollWidth <= d.clientWidth + 1)
));
const save = async () => {
  await click('[data-save-offline]');
  await page.waitForFunction(() => ['ready','error','storage'].includes(document.querySelector('.offline')?.dataset.status),
    null, { timeout: 180000 });
  assert.equal(await page.locator('.offline').getAttribute('data-status'), 'ready', await page.locator('.offline').innerText());
};
const takeCount = () => page.evaluate(async () => {
  const db = await new Promise(resolve => {
    const req = indexedDB.open('stringwork.takes.v1');
    req.onsuccess = () => resolve(req.result);
  });
  const counts = await Promise.all(['takes','audio'].map(name => new Promise(resolve => {
    const req = db.transaction(name).objectStore(name).count();
    req.onsuccess = () => resolve(req.result);
  })));
  db.close();
  return counts;
});

// Exercise the real MediaRecorder, decoder and audio output. The only input
// is a quiet noise buffer sent directly to a stream in this temporary profile.
await context.addInitScript(() => {
  let mic;
  const original = AudioBufferSourceNode.prototype.start;
  window.starts = [];
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.context !== mic) window.starts.push(this.buffer?.duration);
    return original.apply(this, args);
  };
  window.fakeInput = async () => {
    mic ??= new AudioContext();
    await mic.resume();
    const stream = mic.createMediaStreamDestination();
    const source = mic.createBufferSource();
    const noise = mic.createBuffer(1, mic.sampleRate, mic.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() - .5) * .015;
    source.buffer = noise;
    source.loop = true;
    source.connect(stream);
    source.start();
    return stream.stream;
  };
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: window.fakeInput } });
});
try {
  await page.goto(base + '#offline');
  await page.locator('.offline').waitFor();
  await noOverflow();
  await snapshot('setup');
  if (!live) {
    await click('[data-save-offline]');
    await page.locator('.offline[data-status=error]').waitFor({ timeout: 60000 });
    assert.equal(firstSampleRequests, 1);
  }
  await save();
  if (!live) assert.equal(firstSampleRequests, 1, 'The previous download should be reused');
  await noOverflow();
  await snapshot('saved');
  const cached = await page.evaluate(async () => {
    const keys = (await caches.keys()).filter(k => k.startsWith('stringwork-offline:'));
    const all = (await Promise.all(keys.map(async k => (await caches.open(k)).keys()))).flat().map(r => r.url);
    return { notes: all.filter(k => k.endsWith('.mp3')).length, room: all.some(k => k.endsWith('connected-room.wav')),
      extra: all.filter(k => !/\.(html|webmanifest|txt|js|css|woff2?|mp3|wav)$/.test(k)) };
  });
  assert.deepEqual(cached, { notes: 384, room: true, extra: [] });
  console.log('ok  Installed scoped offline player, 384 guitar samples and room sound');
  await tap('close-modal');
  if (!live) {
    await page.evaluate(async () => {
      const name = (await caches.keys()).find(k => k.includes('guitars-'));
      await (await caches.open(name)).delete(new URL('audio/picked/1-1.mp3', location.href));
    });
    await tap('open-sound');
    await page.locator('.offline[data-status=error]').waitFor();
    await save();
    await tap('close-modal');
    console.log('ok  Missing note detected and repaired');
  }

  await click('[data-nav=write]');
  await tap('bring-line');
  await page.fill('#line-title', 'Evening study');
  await page.fill('#line-key', 'G');
  await page.fill('#line-bpm', '190');
  await page.fill('#line-text', 'G4:1');
  await click('.line-editor [type=submit]');
  await page.locator('.practice-title:has-text("Evening study")').waitFor();
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() - 7 * 86400000; });
  await click('[data-ink=draw]');
  await page.locator('#practice-tab svg').evaluate(el=>{
    const box=el.getBoundingClientRect();
    for(const type of ['pointerdown','pointerup']) el.dispatchEvent(new PointerEvent(type,{
      pointerType:'pen',pointerId:11,clientX:box.left+52,clientY:box.top+56,bubbles:true
    }));
  });
  await page.locator('.ink-layer path').waitFor({state:'attached'});
  await click('[data-ink=draw]');
  await record(850);
  await count(1);
  assert.deepEqual(await takeCount(), [1,1]);
  await page.close();
  await context.setOffline(true);
  page = await context.newPage();
  await page.goto(base + '#repertoire');
  await count(1);
  await click('[data-open-lick]');
  assert.equal(await page.locator('.practice-title').innerText(), 'Evening study');
  await page.locator('.ink-layer path').waitFor({state:'attached'});
  assert.equal(await page.locator('#take-panel').isVisible(), false);
  await click('[data-practice-shift="0"]');
  assert.match(await page.locator('.take-caption').innerText(), /· G$/);
  assert.equal(await page.locator('#key-reel').getAttribute('aria-valuetext'), 'A');
  console.log('ok  Cold offline open, private imported lick and actual recorded key survive');
  await record(1600);
  await count(2);
  await click('[data-practice-shift="5"]');
  await record(750);
  await count(3);
  await click('[data-practice-shift="0"]');
  await tap('open-takes');
  await noOverflow();
  await snapshot('phone');
  await page.setViewportSize({ width: 320, height: 640 });
  await noOverflow();
  const sizes = await page.locator('.take-library button:visible, .take-library select').evaluateAll(nodes =>
    nodes.map(n => n.getBoundingClientRect()).map(b => [b.width, b.height]));
  assert.ok(sizes.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(sizes));
  await snapshot('small');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.locator('[data-take]').count(), 3);
  const labels = await page.locator('[data-listen]').allTextContents();
  assert.match(labels[0], /· C/);
  assert.ok(labels.slice(1).every(s => /· G/.test(s)));
  assert.deepEqual(await page.locator('[data-slot]').evaluateAll(nodes => nodes.map(n => n.selectedIndex)), [2,1]);
  await clear();
  await click('[data-pair]');
  await played(2);
  const durations = await page.evaluate(() => window.starts);
  assert.ok(durations[0] > .3 && durations[1] > durations[0] + .25, JSON.stringify(durations));
  await click('[data-pair]');
  await page.locator('[data-slot="0"]').selectOption({ index: 1 });
  assert.deepEqual(await page.locator('[data-slot]').evaluateAll(nodes => nodes.map(n => n.selectedIndex)), [1,2]);
  await clear();
  await click('[data-listen]');
  await played(1);
  await click('[data-listen]');
  const [download] = await Promise.all([page.waitForEvent('download'), click('[data-download]')]);
  assert.match(download.suggestedFilename(), /Evening study - C - .*\.(m4a|webm|ogg)$/);
  assert.equal(await download.failure(), null);
  await click('[data-delete]');
  await click('[data-cancel]');
  assert.deepEqual(await takeCount(), [3,3]);
  await page.setViewportSize({ width: 744, height: 1133 });
  await click('[data-delete]');
  await snapshot('tablet');
  await click('[data-remove]');
  await count(2);
  assert.deepEqual(await takeCount(), [2,2]);
  await tap('close-modal');
  await page.reload();
  await count(2);
  await tap('open-takes');
  assert.equal(await page.locator('[data-take]').count(), 2);
  await tap('close-modal');
  console.log('ok  Recorded offline, played both dates in order, canceled delete, then deleted metadata and audio together');

  await click('[data-open-lick]');
  await click('[data-practice-shift="0"]');
  await tap('compare-b2b');
  await page.locator('[data-act=compare-mine][aria-pressed=true]').waitFor();
  await tap('compare-mine');
  await tap('next-piece');
  assert.equal(await page.locator('#take-panel').isVisible(), false);
  await tap('open-takes');
  assert.equal(await page.locator('[data-take]').count(), 0);
  await tap('close-modal');
  for (const voice of ['connected','picked','fingerstyle','electric']) {
    await tap('open-sound');
    await page.locator('.offline[data-status=ready]').waitFor();
    await click('[data-set-voice="' + voice + '"]');
    await tap('close-modal');
    await clear();
    await tap('play');
    await played(2);
    await tap('play');
  }
  assert.deepEqual(errors, []);
  console.log('ok ', safari ? 'WebKit' : 'Chrome', 'Original to take, no take leakage, all four guitar voices playing offline, no uploads');
} catch (error) {
  console.log('page errors', errors, await page.locator('#toast').textContent({ timeout: 500 }).catch(() => 'no toast'));
  await snapshot('failure').catch(() => {});
  throw error;
} finally {
  await browser.close();
  if (server) await server.close();
}

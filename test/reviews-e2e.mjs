import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright-core';

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const url = process.env.STRINGWORK_URL || pathToFileURL('dist/Stringwork.html').href;
const safari = process.env.WEBKIT === '1';
const browser = await (safari ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
page.setDefaultTimeout(process.env.STRINGWORK_URL ? 25000 : 10000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('response', res => { if (res.status() >= 400) errors.push(res.status() + ' ' + res.url()); });
const snapshot = async name => { if (out) await page.screenshot({ path: out + '/' + name + '.png' }); };
const tap = act => page.locator('[data-act="' + act + '"]').first().tap();
const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('stringwork.prefs.v1')));
const count = () => page.locator('#daily-title .shelf-count').innerText();
const title = () => page.locator('.practice-title').innerText();
const home = () => page.locator('#key-reel').getAttribute('aria-valuetext');
const late = page.locator('.shelf-item[data-id="late-turn"]');
const order = () => page.locator('.due-entry').evaluateAll(nodes => nodes.map(n => n.dataset.lick));
const storage = 'stringwork.prefs.v1';

await page.addInitScript(() => {
  const start = AudioBufferSourceNode.prototype.start;
  window.strikes = 0;
  AudioBufferSourceNode.prototype.start = function (...args) {
    window.strikes++;
    return start.apply(this, args);
  };
});

try {
  await page.goto(url + '#repertoire');
  assert.equal(await count(), '0');
  assert.match(await page.locator('.daily').innerText(), /Like a lick/);
  await page.locator('.daily [data-filter="for-you"]').tap();
  await page.locator('[data-swipe="like"]').tap();
  assert.equal((await read()).progress['late-turn'].shelf, 'repertoire');
  await page.goto(url);
  await page.reload();
  assert.equal(await count(), '1');
  assert.match(await late.innerText(), /Never practiced/);
  assert.equal(await page.evaluate(() => window.strikes), 0);
  await snapshot('first');

  // Use only an isolated, temporary browser profile.
  await page.evaluate(key => {
    const prefs = JSON.parse(localStorage.getItem(key));
    const day = (n, h = 12) => {
      const t = new Date();
      t.setDate(t.getDate() + n);
      return t.setHours(h, 0, 0, 0);
    };
    const record = (id, shelf, due, practiced, learned = 0) => {
      const p = structuredClone(prefs.progress['late-turn']);
      p.keys = [0, 5, -2].map((shift, i) => ({
        shift, tempoPct: i < learned ? 105 : 80, streak: i < learned ? 3 : 0,
        cleanAtTarget: i < learned, lastPracticed: i < learned || i === 0 ? practiced : 0,
      }));
      Object.assign(p, { lickId: id, shelf, dueAt: due, updatedAt: practiced || day(0) });
      prefs.progress[id] = p;
      return p;
    };
    const p = record('late-turn', 'favourite', day(-2), day(-5), 1);
    Object.assign(p.keys[1], { lastPracticed: day(-3), streak: 2, tempoPct: 103 });
    record('high-lonesome-fiddle-line', 'repertoire', day(-1), day(-2));
    record('quiet-minor-lift', 'repertoire', day(0, 0), day(-1));
    record('singing-sixths-open-voice-leading', 'repertoire', day(0, 23), 0);
    record('cascading-thirds-skips', 'repertoire', day(1, 0), day(0), 2);
    record('string-skip-arpeggio-flow', 'repertoire', day(6), day(-1), 3);
    record('oblique-steel-no-bends', 'later', day(-8), 0);
    record('lydian-meadow-pedal', 'practice', day(-4), day(-6));
    record('missing', 'repertoire', day(-6), 0);
    localStorage.setItem(key, JSON.stringify(prefs));
  }, storage);
  await page.reload();
  assert.equal(await count(), '4');
  assert.equal(await page.locator('.due-entry:visible').count(), 3);
  const ids = ['late-turn', 'high-lonesome-fiddle-line', 'quiet-minor-lift', 'singing-sixths-open-voice-leading'];
  assert.deepEqual(await order(), ids);
  assert.equal(await page.locator('.shelf-item').count(), 6);
  assert.equal(await page.locator('.shelf-item').first().getAttribute('data-id'), 'late-turn');
  assert.match(await late.innerText(), /Overdue/);
  assert.match(await late.innerText(), /Last practiced/);
  assert.equal(await late.locator('.learned').count(), 1);
  assert.match(await late.locator('[data-shift="5"]').innerText(), /2\/3/);
  assert.match(await page.locator('.shelf-grid').innerText(), /Due tomorrow/);
  assert.match(await page.locator('.shelf-grid').innerText(), /Practiced yesterday/);
  for (const [width, height, name] of [[390,844,'phone'], [320,640,'narrow'], [744,1133,'tablet'], [1133,744,'landscape']]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const bad = await page.locator('.daily button:visible, .shelf-item button').evaluateAll(nodes => nodes.flatMap(n => {
      const b = n.getBoundingClientRect();
      return b.x < 0 || b.right > innerWidth + 1 || b.width < 44 || b.height < 44 || n.scrollWidth > n.clientWidth + 1 ? [n.outerHTML] : [];
    }));
    assert.deepEqual(bad, [], name + ' controls should fit');
    await snapshot(name);
  }
  await page.locator('.daily summary').tap();
  assert.equal(await page.locator('.due-entry:visible').count(), 4);
  await page.locator('.due-entry').last().tap();
  assert.match(await title(), /Singing Sixths/);
  assert.match(await page.locator('.review-nav').innerText(), /4 of 4/);
  assert.equal(await page.locator('[data-act="next-piece"]').innerText(), 'Finish');
  await page.waitForFunction(() => window.strikes > 0);
  await tap('repertoire');
  assert.equal(await count(), '4');
  await late.locator('.shelf-play').tap();
  assert.equal(await title(), 'Late Turn');
  assert.equal(await page.locator('[data-act="play"]').innerText(), 'Stop');
  await tap('repertoire');
  await late.locator('[data-open-lick]').tap();
  assert.equal(await page.locator('[data-act="play"]').innerText(), 'Play');
  assert.equal(await home(), 'A');
  await tap('repertoire');
  await late.locator('[data-shift="5"]').tap();
  assert.equal(await home(), 'A');
  assert.match(await page.locator('.key-chip.active').innerText(), /^D/);
  await tap('rep-clean');
  await tap('repertoire');
  assert.equal(await count(), '3');
  assert.equal(await late.locator('.learned').count(), 2);
  assert.match(await late.innerText(), /Practiced today/);
  await page.reload();
  assert.equal(await count(), '3');
  assert.equal((await read()).homeTonic, 9);
  assert.deepEqual(await order(), ids.slice(1));
  console.log('ok  Return visits, favourites, progress, one-tap playback, three keys and Home');

  await page.setViewportSize({ width: 390, height: 844 });
  await tap('play-due');
  assert.match(await title(), /High Lonesome/);
  await page.waitForFunction(() => window.strikes > 0);
  await snapshot('queue');
  for (const width of [320, 390, 744, 1133]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : width === 1133 ? 744 : 844 });
    await page.waitForTimeout(90);
    assert.ok(await page.locator('.review-controls button').evaluateAll(nodes => nodes.length === 5 && nodes.every(n => {
      const b = n.getBoundingClientRect();
      return b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && b.height >= 44 && b.width >= 44
        && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === n;
    })), 'Review controls should be in reach at ' + width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await tap('rep-miss');
  await page.keyboard.press('ArrowRight');
  assert.equal(await title(), 'Quiet Minor Lift');
  assert.match(await page.locator('.review-nav').innerText(), /2 of 3/);
  await tap('play');
  await tap('next-piece');
  assert.match(await title(), /Singing Sixths/);
  assert.equal(await page.locator('[data-act="next-piece"]').innerText(), 'Finish');
  await tap('next-piece');
  assert.deepEqual(await order(), ids.slice(2));
  await tap('play-due');
  await tap('repertoire');
  assert.equal(await count(), '2');
  console.log('ok  Stable order through grading, pedal skips, stop, finish and early exit');

  // Two short imports allow a real, end-to-end audio run, including the last piece alone.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('[data-nav="write"]').tap();
  for (const name of ['First line', 'Second line']) {
    await tap('bring-line');
    await page.fill('#line-title', name);
    await page.fill('#line-key', 'A');
    await page.fill('#line-bpm', '240');
    await page.fill('#line-text', 'E4:1');
    await page.locator('.line-editor [type="submit"]').tap();
    assert.equal(await title(), name);
    await page.locator('[data-nav="write"]').tap();
  }
  await page.evaluate(key => {
    const prefs = JSON.parse(localStorage.getItem(key));
    prefs.progress[prefs.customLicks[0].id].keys[0].tempoPct = 100;
    localStorage.setItem(key, JSON.stringify(prefs));
  }, storage);
  await page.reload();
  assert.equal(await count(), '2');
  await tap('play-due');
  assert.equal(await title(), 'First line');
  await page.waitForFunction(() => document.querySelector('[data-pass]')?.textContent.includes('2 / 3'));
  await tap('rep-clean');
  assert.match(await page.locator('[data-pass]').innerText(), /2 \/ 3/);
  await page.locator('.practice-title:has-text("Second line")').waitFor();
  assert.match(await page.locator('[data-tempo]').innerText(), /100%/);
  assert.match(await page.locator('.review-nav').innerText(), /2 of 2/);
  assert.equal(await count(), '1');
  await tap('play-due');
  assert.match(await title(), /Second line/);
  await page.locator('#daily-title').waitFor();
  assert.equal(await count(), '1');
  const state = await read();
  assert.equal(state.progress[state.customLicks[0].id].totalReps, 0);
  await page.locator('.due-entry').tap();
  await tap('rep-miss');
  await tap('repertoire');
  assert.equal(await count(), '0');
  assert.match(await page.locator('.daily').innerText(), /caught up/);
  await snapshot('done');
  await page.reload();
  await page.locator('#swipe-card').waitFor();
  await page.goto(url + '#repertoire');
  assert.equal(await count(), '0');
  assert.equal(await page.locator('.shelf-item').count(), 2);
  // An open shelf should also turn over when the local day changes.
  const tonight = await page.evaluate(() => new Date().setHours(23, 59, 45, 0));
  await page.clock.install({ time: tonight });
  await page.reload();
  assert.equal(await count(), '0');
  await page.clock.fastForward(20000);
  assert.equal(await count(), '2');
  assert.match(await page.locator('.shelf-grid').innerText(), /Practiced yesterday/);
  assert.deepEqual(errors, []);
  console.log('ok ', safari ? 'WebKit' : 'Chrome', 'Automatic handoff and stop, single review, no credit for listening, midnight rollover');
} finally {
  await browser.close();
}

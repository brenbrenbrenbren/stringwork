import { chromium, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const output = process.argv[2];
if (output) mkdirSync(output, { recursive: true });
const url = (process.env.STRINGWORK_URL || pathToFileURL('dist/Stringwork.html').href) + '#melody';
const safari = process.env.WEBKIT === '1';
const browser = await (safari ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
const page = await browser.newPage({ viewport: { width: 1133, height: 744 }, hasTouch: true });
page.setDefaultTimeout(process.env.STRINGWORK_URL ? 25000 : 7500);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
const snapshot = async name => { if (output) await page.screenshot({ path: output + '/' + name + '.png' }); };
const button = name => page.locator('[data-act="' + name + '"]').first();
const tap = name => button(name).tap();
const toggle = () => tap('toggle-melody');
const change = button('toggle-melody');
const frets = () => page.locator('.tab-fret').evaluateAll(notes =>
  notes.map(n => [n.getAttribute('x'), n.getAttribute('y'), n.textContent].join(',')));
const tempo = () => page.locator('[data-tempo]').innerText();
const progress = () => page.evaluate(() => JSON.parse(localStorage.getItem('stringwork.prefs.v1'))?.progress ?? {});
const checkWidth = async () => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const rect = await change.boundingBox();
  assert.ok(rect.x >= 0 && rect.x + rect.width <= page.viewportSize().width && rect.height >= 44);
};
await page.addInitScript(() => {
  const start = AudioBufferSourceNode.prototype.start;
  window.attacks = [];
  AudioBufferSourceNode.prototype.start = function(time, ...args) {
    if (this.buffer.duration > .2) window.attacks.push({ time, cents: this.detune.value });
    return start.call(this, time, ...args);
  };
});
const firstAttack = async () => {
  await page.waitForFunction(() => window.attacks.length > 0);
  return page.evaluate(() => window.attacks.filter(a => Math.abs(a.time - window.attacks[0].time) < 0.05).length);
};
try {
  await page.goto(url);
  assert.equal(await change.innerText(), 'Add harmony');
  assert.equal(await button('open-sound').innerText(), 'Connected nylon');
  assert.match(await tempo(), /^75% · 54 bpm/);
  const melody = await frets();
  assert.equal(melody.length, 19);
  const chords = await page.locator('.tab-chord').allTextContents();
  assert.equal(await page.locator('.tab-nashville').count(), 5);
  await checkWidth();
  await snapshot('melody');
  await tap('play');
  assert.equal(await firstAttack(), 1);
  assert.equal(await page.evaluate(() => window.attacks[0].cents), 17);
  await page.evaluate(() => { window.attacks = []; });
  await toggle();
  assert.equal(await firstAttack(), 3);
  assert.deepEqual(await page.evaluate(() => window.attacks.slice(0, 3).map(a => a.cents)), [0, 0, 17]);
  assert.equal(await button('play').innerText(), 'Stop');
  await tap('play');
  const full = await frets();
  assert.ok(full.length > melody.length && melody.every(n => full.includes(n)));
  assert.deepEqual(await page.locator('.tab-chord').allTextContents(), chords);
  assert.match(await tempo(), /^75% · 54 bpm/);
  await snapshot('harmony');

  await page.locator('[data-act=tools]').click();
  await page.locator('[data-mode="chords"]').tap();
  await toggle();
  assert.deepEqual(await frets(), melody);
  assert.equal(await page.locator('[data-mode="lead"]').getAttribute('aria-pressed'), 'true');
  const before = await progress();
  await tap('rep-clean');
  assert.deepEqual(await progress(), before);
  await page.locator('[data-practice-shift="5"]').tap();
  const moved = await frets();
  assert.notDeepEqual(moved, melody);
  assert.equal(moved.length, melody.length);
  await page.locator('.tab-chord').first().tap();
  await page.locator('[data-bar-edit="loop"]').tap();
  await tap('ramp');
  await toggle();
  const combined = await frets();
  assert.ok(moved.every(n => combined.includes(n)));
  assert.equal(await page.locator('[data-mode="lead"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await button('clear-loop').count(), 1);
  assert.match(await tempo(), /^50%/);
  await tap('ramp');
  await page.locator('[data-nav="discover"]').tap();
  assert.equal(await change.count(), 0);
  for (let i = 0; i < 9 && !await change.count(); i++) await page.locator('[data-swipe="pass"]').tap();
  assert.equal(await change.innerText(), 'Melody only');
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await checkWidth();
    await snapshot('feed-' + width);
  }
  await toggle();
  assert.equal(await change.innerText(), 'Add harmony');
  await checkWidth();
  await tap('open-card-practice');
  assert.equal(await change.innerText(), 'Add harmony');
  await checkWidth();
  await snapshot('phone-practice');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.locator('[data-nav="write"]').tap();
  await page.locator('[data-wstyle="sixths"]').tap();
  await tap('new-variation');
  const draft = await frets();
  await toggle();
  assert.ok((await frets()).length < draft.length);
  await tap('practice-draft');
  assert.equal(await change.innerText(), 'Add harmony');
  await toggle();
  assert.equal((await frets()).length, draft.length);
  assert.deepEqual(errors, []);
  console.log(safari ? 'WebKit' : 'Chrome', 'melody and harmony:', melody.length, full.length, 'frets, 1 and 3 opening attacks, verified in all views');
} finally {
  await browser.close();
}

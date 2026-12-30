import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright-core';

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const base = process.env.STRINGWORK_URL || pathToFileURL('dist/Stringwork.html').href;
const safari = process.env.WEBKIT === '1';
const browser = await (safari ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
const page = await browser.newPage({ viewport: { width: 1133, height: 744 }, hasTouch: true });
page.setDefaultTimeout(process.env.STRINGWORK_URL ? 30000 : 15000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
const button = name => page.locator('[data-act="' + name + '"]').first();
const tap = name => button(name).tap();
const voice = () => button('open-sound').innerText();
const tempo = () => page.locator('[data-tempo]').innerText();
const playThrough = async count => {
  await page.evaluate(() => { window.attacks = []; window.slides = []; });
  await tap('play');
  await page.waitForFunction(n => window.attacks.length >= n, count);
  await tap('play');
  return page.evaluate(() => ({ notes: window.attacks, slides: window.slides }));
};
await page.addInitScript(() => {
  const start = AudioBufferSourceNode.prototype.start;
  const curve = AudioParam.prototype.setValueCurveAtTime;
  window.attacks = [];
  window.slides = [];
  AudioBufferSourceNode.prototype.start = function(time, offset, ...args) {
    window.attacks.push({ time, offset, rate: this.playbackRate.value, cents: this.detune.value });
    return start.call(this, time, offset, ...args);
  };
  AudioParam.prototype.setValueCurveAtTime = function(values, ...args) {
    window.slides.push(values[values.length - 1] - values[0]);
    return curve.call(this, values, ...args);
  };
});

try {
  await page.goto(base + '#connected');
  assert.equal(await page.locator('.practice-title').innerText(), 'Late Turn');
  assert.equal(await voice(), 'Connected nylon');
  assert.match(await tempo(), /^100% · 104 bpm/);
  assert.equal(await page.locator('[data-mode="lead"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.tab-fret').count(), 30);
  if (out) await page.screenshot({ path: out + '/late-turn.png' });
  const { notes, slides } = await playThrough(30);
  assert.deepEqual(slides.slice(0, 2), [100, 200]);
  assert.deepEqual(notes.slice(0, 9).map(n => n.offset), [0, 0, 0, .032, 0, .032, 0, 0, .076]);
  assert.ok(Math.abs(notes[1].time - notes[0].time - (.75 * 60 / 104 + .010)) < .002);
  assert.ok(Math.abs(notes[29].time - notes[0].time - (14 * 60 / 104 + .020)) < .002);

  // Isolating bar two removes the preceding slide. Keep the beat, pick the D.
  await page.locator('.tab-chord').nth(1).tap();
  await page.locator('[data-bar-edit="loop"]').tap();
  await tap('ramp');
  assert.match(await tempo(), /^50% · 52 bpm/);
  const slow = await playThrough(4);
  assert.deepEqual(slow.notes.slice(0, 4).map(n => n.offset), [0, 0, 0, .032]);
  assert.ok(slow.notes.every(n => n.rate === 1));
  assert.equal(slow.notes[1].cents, notes[9].cents);
  assert.ok(Math.abs(slow.notes[1].time - slow.notes[0].time - (60 / 52 - .006)) < .002);

  await tap('open-sound');
  assert.equal(await page.locator('[data-set-voice="connected"]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-set-voice="picked"]').tap();
  await tap('close-modal');
  assert.equal(await voice(), 'Picked nylon');
  // A normal reload respects the saved choice. The audition link applies to this piece.
  await page.goto(base);
  await page.reload();
  assert.equal(await voice(), 'Picked nylon');
  await tap('open-sound');
  await page.locator('[data-set-voice="connected"]').tap();
  await tap('close-modal');
  await page.reload();
  assert.equal(await voice(), 'Connected nylon');
  assert.deepEqual(errors, []);
  console.log(safari ? 'WebKit' : 'Chrome', 'Late Turn, 30 attacks, two slides, isolated second bar at 52 bpm and saved voice passed');
} finally {
  await browser.close();
}

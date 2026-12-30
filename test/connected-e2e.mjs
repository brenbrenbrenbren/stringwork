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
  await page.evaluate(() => { window.attacks = []; });
  await tap('play');
  await page.waitForFunction(n => window.attacks.length >= n, count);
  await tap('play');
  return page.evaluate(() => window.attacks);
};
await page.addInitScript(() => {
  const start = AudioBufferSourceNode.prototype.start;
  const curve = AudioParam.prototype.setValueCurveAtTime;
  window.attacks = [];
  const moves = new WeakMap();
  AudioBufferSourceNode.prototype.start = function(time, offset, ...args) {
    if (this.buffer.duration > .2) window.attacks.push({ time, offset, rate: this.playbackRate.value, cents: this.detune.value,
      moves: moves.get(this.detune) ?? [] });
    return start.call(this, time, offset, ...args);
  };
  AudioParam.prototype.setValueCurveAtTime = function(values, ...args) {
    if (!moves.has(this)) moves.set(this, []);
    moves.get(this).push({ cents: values[values.length - 1] - values[0], duration: args[1] });
    return curve.call(this, values, ...args);
  };
});

try {
  await page.goto(base + '#connected');
  assert.equal(await page.locator('.practice-title').innerText(), 'Late Turn');
  assert.equal(await voice(), 'Connected nylon');
  assert.match(await tempo(), /^100% · 104 bpm/);
  await page.locator('[data-act=tools]').click();
  assert.equal(await page.locator('[data-mode="lead"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.tab-fret').count(), 30);
  if (out) await page.screenshot({ path: out + '/late-turn.png' });
  const notes = await playThrough(21);
  assert.ok(notes.every(n => n.offset === 0));
  const moves = notes.flatMap(n => n.moves);
  assert.deepEqual(moves.filter(m => m.duration > .01).map(m => m.cents), [100, 200]);
  assert.deepEqual(moves.filter(m => m.duration <= .01).map(m => m.cents), [-200,-100,100,-200,-100,-100,-200]);
  assert.deepEqual(notes[16].moves.map(m => m.cents), [-100,-200,200]);
  assert.ok(Math.abs(notes[1].time - notes[0].time - (.75 * 60 / 104 + .010)) < .002);
  assert.ok(Math.abs(notes[20].time - notes[0].time - (14 * 60 / 104 + .020)) < .002);

  // Start in the sustain of the C# shifted up to D on both passes.
  await page.locator('.tab-chord').nth(1).tap();
  await page.locator('[data-bar-edit="loop"]').tap();
  await tap('ramp');
  assert.match(await tempo(), /^50% · 52 bpm/);
  const slow = await playThrough(7);
  assert.ok(slow.every(n => n.rate === 1));
  for (const i of [0, 6]) {
    assert.ok(slow[i].offset >= .09);
    assert.equal(slow[i].cents, notes[5].cents + 100);
  }
  assert.equal(slow[1].cents, notes[6].cents);
  assert.ok(Math.abs(slow[1].time - slow[0].time - (60 / 52 - .004)) < .002);
  assert.ok(Math.abs(slow[6].time - slow[0].time - 4 * 60 / 52) < .002);

  for (const guitar of ['fingerstyle', 'electric', 'picked']) {
    await tap('open-sound');
    if (guitar === 'fingerstyle') {
      assert.equal(await page.locator('[data-set-voice="connected"]').getAttribute('aria-pressed'), 'true');
    }
    await page.locator('[data-set-voice="' + guitar + '"]').tap();
    await tap('close-modal');
    const bar = await playThrough(4);
    assert.ok(bar[0].offset >= .09);
    assert.deepEqual(bar.slice(0, 4).flatMap(n => n.moves.map(m => m.cents)), [100, -200]);
  }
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
  console.log(safari ? 'WebKit' : 'Chrome', 'Late Turn, 21 picks and 9 fret changes, two ringing bar-two entries and saved voice passed');
} finally {
  await browser.close();
}

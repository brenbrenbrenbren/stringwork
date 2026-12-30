import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? '';
if (out) mkdirSync(out, { recursive: true });

const port = Number(process.env.PORT ?? 4192);
const server = await preview({ preview: { port, host: '127.0.0.1' } });
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});

const failures = [];
function check(label, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : ` :: ${detail}`}`);
  if (!ok) failures.push(`${label}: ${detail}`);
}

try {
  // 1. iPad mini landscape (1133x744): full interactive walkthrough + screenshots
  {
    const ctx = await browser.newContext({ viewport: { width: 1133, height: 744 }, hasTouch: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('response', (res) => { if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`); });

    // Hook AudioContext destination to verify actual real audio amplitude hits the output!
    await page.addInitScript(() => {
      const origConnect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (dest, ...rest) {
        if (dest === this.context.destination && !(this instanceof AnalyserNode)) {
          const analyser = (window.__ears ??= new AnalyserNode(this.context, { fftSize: 4096 }));
          origConnect.call(this, analyser);
          origConnect.call(analyser, dest);
          return dest;
        }
        return origConnect.call(this, dest, ...rest);
      };
      window.__peakAudio = () => {
        if (!window.__ears) return 0;
        const buf = new Float32Array(4096);
        window.__ears.getFloatTimeDomainData(buf);
        let max = 0;
        for (let i = 0; i < buf.length; i++) max = Math.max(max, Math.abs(buf[i]));
        return max;
      };
    });

    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForSelector('.tab-fret');

    check('iPad Discover: no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    check('iPad Discover: starts in key A', (await page.getAttribute('#key-reel', 'aria-valuetext')) === 'A');
    const chordsBefore = await page.evaluate(() => [...document.querySelectorAll('.tab-chord')].map((e) => e.textContent).join(' | '));
    check('iPad Discover: shows chords + Nashville numbers', chordsBefore.includes('A') && chordsBefore.includes('1'), chordsBefore);
    if (out) await page.screenshot({ path: `${out}/ipad_discover.png` });

    // This browser explicitly allows autoplay. Verify output before the first gesture.
    await page.waitForFunction(() => window.__peakAudio() > .01, null, { timeout: 7000 });
    const peak = await page.evaluate(() => window.__peakAudio());
    check('iPad Discover: real acoustic audio plays', peak > 0.01, `peak=${peak.toFixed(4)}`);
    await page.click('[data-act="play"]'); // stop

    // Move shared Key Roller to G (tonic 7) and verify tab + chords transpose together
    await page.locator('#key-reel span[data-tonic="7"]').first().click();
    await page.waitForTimeout(150);
    const chordsAfter = await page.evaluate(() => [...document.querySelectorAll('.tab-chord')].map((e) => e.textContent).join(' | '));
    check('Key roller transposes chords to G', chordsAfter.includes('G1') || chordsAfter.includes('G'), chordsAfter);

    // Move back to A and click Practice
    await page.locator('#key-reel span[data-tonic="9"]').first().click();
    await page.waitForTimeout(150);
    await page.click('[data-act="open-card-practice"]');
    await page.waitForSelector('.practice-deck');
    check('iPad Practice: no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (out) await page.screenshot({ path: `${out}/ipad_practice.png` });

    // Test Ear-First veil
    await page.locator('[data-act=tools]').click();
    await page.click('[data-act="toggle-ear"]');
    await page.waitForSelector('.ear-veil');
    if (out) await page.screenshot({ path: `${out}/ipad_practice_ear.png` });
    await page.click('[data-act="reveal-ear"]');

    // Switch to Write view and run a plain-English request
    await page.click('[data-nav="write"]');
    await page.waitForSelector('#plain-prompt');
    await page.fill('#plain-prompt', 'something sparse in thirds over G D Em C');
    await page.click('[data-act="run-prompt"]');
    await page.waitForTimeout(180);
    const writeChords = await page.evaluate(() => [...document.querySelectorAll('.tab-chord')].map((e) => e.textContent).join(' '));
    check('Write plain-English request writes G D Em C', writeChords.includes('G') && writeChords.includes('Em'), writeChords);
    if (out) await page.screenshot({ path: `${out}/ipad_write.png` });

    // Open Sound & Controls sheet
    await page.click('[data-act="open-sound"]');
    await page.waitForSelector('dialog[open]');
    if (out) await page.screenshot({ path: `${out}/ipad_sound_modal.png` });
    await page.click('[data-act="close-modal"]');

    check('iPad walkthrough: zero console/page errors', errors.length === 0, errors.join(' ; '));
    await ctx.close();
  }

  // 2. iPhone portrait (390x844) + iPad portrait (744x1133)
  for (const [label, width, height] of [
    ['iphone_discover', 390, 844],
    ['ipad_portrait_discover', 744, 1133],
  ]) {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForSelector('.tab-fret');
    check(`${label}: no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    check(`${label}: zero errors`, errors.length === 0, errors.join(' ; '));
    if (out) await page.screenshot({ path: `${out}/${label}.png` });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.httpServer.close();
}

if (failures.length) {
  console.error(`\n${failures.length} browser checks failed.`);
  process.exit(1);
}
console.log('\nAll browser, layout, and live audio checks passed.');

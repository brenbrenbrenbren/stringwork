import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { chromium, webkit } from 'playwright-core';

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const server = process.env.STRINGWORK_URL ? null : await preview({preview:{port:4199,host:'127.0.0.1'}});
const url = process.env.STRINGWORK_URL || 'http://127.0.0.1:' + server.httpServer.address().port + '/';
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
try {
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
      const context=new AudioContext();
      return context.createMediaStreamDestination().stream;
    }}});
  });
  await page.goto(url+'#patterns');
  await page.waitForSelector('.patterns svg');
  await page.evaluate(()=>document.fonts.ready);
  await page.selectOption('#pattern-mode','4');
  await page.locator('[data-act=pattern-pos]').nth(1).tap();
  assert.equal(await page.inputValue('#pattern-line'),'3');
  for(const i of [4,5,6,7,8,9,0,1]) {
    await page.selectOption('#pattern-line',String(i));
    assert.equal(await page.inputValue('#pattern-line'),String(i));
  }
  await tap('pattern-line');
  for (const [width,height] of [[390,844],[320,640],[820,1180],[1180,820]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(300);
    await snapshot('shape'+width);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.locator('#key-reel span[data-tonic="8"]').nth(1).tap();
  await page.waitForTimeout(250);
  assert.equal((await read()).homeTonic,8);
  assert.match(await page.locator('.patterns svg').getAttribute('aria-label'),/^G# Dorian|^Ab Dorian/);
  await tap('play');
  await page.waitForSelector('[data-act=play]:text("Stop")');
  await tap('play');
  await tap('pattern-save');
  assert.equal((await read()).progress['pattern-4-1-2'].shelf,'repertoire');
  await page.reload();
  await tap('patterns');
  await tap('pattern-save');
  await tap('repertoire');
  await page.locator('.due-entry[data-lick="pattern-4-1-2"]').first().tap();
  await page.waitForSelector('.patterns svg');
  assert.equal(await page.inputValue('#pattern-mode'),'4');
  await page.waitForSelector('[data-act=play]:text("Stop")');
  await tap('listen');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.coach').count(),1,await page.locator('body').innerText());
  await page.locator('[data-act=listen-stop]').waitFor();
  await tap('listen-stop');
  await page.waitForSelector('.patterns svg');
  await page.locator('[data-nav=practice]').tap();
  assert.equal(await page.locator('.patterns').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Patterns OK');
} finally {
  await browser.close();
  await server?.close();
}

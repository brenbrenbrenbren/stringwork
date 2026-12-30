import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright-core';
import { preview } from 'vite';

const out = process.argv[2];
if (out) mkdirSync(out, {recursive:true});
const server = process.env.STRINGWORK_URL ? null : await preview({preview:{port:4198,host:'127.0.0.1'}});
const url = process.env.STRINGWORK_URL || 'http://127.0.0.1:' + server.httpServer.address().port + '/';
const browser = await (process.env.WEBKIT ? webkit.launch() : chromium.launch({channel:'chrome'}));
const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
const errors = [];
page.on('pageerror', e=>errors.push(e.message));
page.on('request', r=>{ if (r.method() !== 'GET') errors.push(r.method()); });
const tap = name => page.locator('[data-act="'+name+'"]').first().tap();
const snap = async name => { if (out) await page.screenshot({path:out+'/'+name+'.png'}); };
page.setDefaultTimeout(9500);
try {
  await page.addInitScript(files=>{
    window.calls = 0;
    const Context = AudioContext;
    window.AudioContext = class extends Context {
      constructor(...args) { super(...args); window.ctx = this; }
    };
    // Only simulated input. Pass the nylon samples through the real capture graph.
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
      window.calls++;
      const stream = window.ctx.createMediaStreamDestination();
      window.stream = stream;
      const notes = await Promise.all(files.map(f=>ctx.decodeAudioData(Uint8Array.from(atob(f),c=>c.charCodeAt(0)).buffer)));
      let count = 0;
      const start = window.originalStart ??= OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function(t){
        const i = count++ % 8;
        if (i >= 4 && window.mode !== 'silent') {
          const src=ctx.createBufferSource();
          src.buffer=notes[window.mode==='wrong' && i===5 ? 0 : i-4];
          src.connect(stream);
          src.start(t+.035,0,.185);
        }
        return start.call(this,t);
      };
      return stream.stream;
    }}});
  },[0,2,4,5].map(f=>readFileSync('public/audio/picked/5-'+f+'.mp3','base64')));
  await page.goto(url+'#practice');
  await page.waitForSelector('[data-act=listen]');
  await page.evaluate(()=>document.fonts.ready);
  await snap('phone');
  await page.setViewportSize({width:834,height:1112});
  await page.waitForTimeout(250);
  await snap('ipad');
  await page.setViewportSize({width:1133,height:744});
  await page.waitForTimeout(250);
  await snap('wide');
  await page.setViewportSize({width:390,height:844});
  await page.locator('[data-nav=write]').tap();
  await tap('bring-line');
  await page.fill('#line-title','Four steps');
  await page.fill('#line-bpm','200');
  await page.fill('#line-key','G');
  await page.fill('#line-text','E4:1 F#4:1 G#4:1 A4:1');
  await page.locator('.line-editor [type=submit]').tap();
  const progress = () => page.evaluate(()=>{
    const p=JSON.parse(localStorage.getItem('stringwork.prefs.v1'));
    return p.progress[p.customLicks[0].id];
  });
  assert.equal(await page.evaluate(()=>window.calls),0);
  await tap('listen');
  await page.waitForSelector('[data-grade=clean]');
  await snap('clean');
  await page.waitForFunction(()=>document.querySelector('.coach')?.innerText.includes('208 bpm'));
  assert.equal((await progress()).totalReps,3);
  await tap('listen-miss');
  const p=await progress();
  assert.equal(p.totalReps,3);
  assert.equal(p.keys[0].tempoPct,95);
  assert.equal(p.keys[0].cleanAtTarget,false);
  assert.ok(p.dueAt>Date.now());
  await tap('listen-lock');
  await page.evaluate(()=>window.mode='wrong');
  await tap('listen-again');
  await page.waitForSelector('.tab-pill.missed');
  await snap('wrong');
  assert.equal((await progress()).keys[0].tempoPct,95);
  await tap('listen-stop');
  await tap('listen-clean');
  assert.equal((await progress()).totalReps,4);
  await page.evaluate(()=>window.mode='silent');
  await tap('listen-again');
  await page.waitForSelector('[data-grade=unclear]');
  assert.equal((await progress()).totalReps,4);
  assert.equal(await page.evaluate(()=>stream.stream.getTracks()[0].readyState),'ended');
  await tap('listen-again');
  await page.locator('[data-nav=write]').tap();
  await page.waitForFunction(()=>stream.stream.getTracks()[0].readyState==='ended');
  await page.reload();
  assert.equal(await page.evaluate(()=>window.calls),0);
  assert.deepEqual(errors,[]);
  console.log('Listen passed. Opt-in, private nylon input, tempo, correction, mastery, lock, wrong note, silence, navigation and reload.');
} catch(e) {
  await snap('failure');
  console.log(errors, await page.locator('body').innerText());
  throw e;
} finally {
  await browser.close();
  await server?.close();
}

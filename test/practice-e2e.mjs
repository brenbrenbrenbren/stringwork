import { chromium, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { writeMidi } from 'midi-file';

const out = process.argv[2];
if (out) mkdirSync(out, {recursive:true});
const useWebkit = process.env.WEBKIT === '1';
const browser = await (useWebkit ? webkit.launch() : chromium.launch({channel:'chrome'}));
const url = pathToFileURL('dist/Stringwork.html').href + '#listen';
const page = await browser.newPage({viewport:{width:1133,height:744}, hasTouch:true});
const issues = [];
page.on('pageerror',e=>{issues.push(e.message);console.error(e.message);});
page.setDefaultTimeout(7500);
const button = name => page.locator('[data-act="' + name + '"]');
const snapshot = async name => { if (out) await page.screenshot({path:out+'/'+name+'.png'}); };
const noScroll = () => page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth);
const status = () => page.locator('[data-tempo]').innerText();
const waitPass = async n => page.waitForFunction(n=>document.querySelector('[data-pass]')?.textContent.includes('Pass '+n),n);
let network = [];
page.on('request',r=>{if(r.url().startsWith('http')) network.push(r.url());});
await page.addInitScript(()=>{
  const start = AudioBufferSourceNode.prototype.start;
  window.attacks = [];
  AudioBufferSourceNode.prototype.start = function(time,...args) {
    if (this.buffer.duration > .2) window.attacks.push([time, this.playbackRate.value, this.buffer.duration]);
    return start.call(this,time,...args);
  };
});
try {
  await page.goto(url);
  await button('play').waitFor();
  assert.equal(await button('open-sound').innerText(), 'Fingerstyle');
  await page.locator('[data-act=tools]').click();
  await button('ramp').click();
  assert.match(await status(),/^50%/);
  await snapshot('ramp');
  await button('open-repertoire').click();
  await button('bring-line').click();
  await snapshot('import');
  await page.fill('#line-title','Clip A');
  await page.fill('#line-bpm','240');
  await page.fill('#line-key','A');
  await page.fill('#line-text','E4:1');
  await page.click('.line-editor [type="submit"]');
  await page.waitForSelector('.practice-title:has-text("Clip A")');
  assert.match(await status(), /50% · 120 bpm/);
  await button('play').click();
  await waitPass(3);
  assert.match(await status(), /60% · 144 bpm/);
  const times = await page.evaluate(()=>window.attacks);
  assert.ok(times.length>=3 && times.every(([,rate]) => rate===1),JSON.stringify(times));
  assert.ok(Math.abs(times[1][0]-times[0][0]-2)<.002 && Math.abs(times[2][0]-times[1][0]-4/2.2)<.002);
  await button('play').click();
  assert.match(await status(),/50%/);
  const progress = await page.evaluate(()=>JSON.parse(localStorage.getItem('stringwork.prefs.v1')));
  assert.equal(progress.progress[progress.customLicks[0].id].totalReps,0);
  console.log('ok   Offline fingerstyle, two tempo increases, pitch unchanged, restart and no automatic mastery');
  await button('ramp').click();
  await button('open-repertoire').click();
  await button('bring-line').click();
  const midi = Buffer.from(writeMidi({header:{format:0,numTracks:1,ticksPerBeat:480},tracks:[[
    {deltaTime:0,type:'setTempo',microsecondsPerBeat:250000},
    {deltaTime:0,type:'noteOn',channel:0,noteNumber:69,velocity:90},
    {deltaTime:240,type:'noteOff',channel:0,noteNumber:69,velocity:0}
  ]]}));
  await page.locator('#line-file').setInputFiles({name:'Clip B.mid',mimeType:'audio/midi',buffer:midi});
  await page.waitForSelector('.line-status:has-text("MIDI loaded")');
  await page.click('.line-editor [type="submit"]');
  await page.waitForSelector('.practice-title:has-text("Clip B")');
  await button('open-repertoire').click();
  await button('play-set').click();
  await page.waitForSelector('.practice-title:has-text("Clip A")');
  await page.waitForSelector('[data-act="play"]:has-text("Play")');
  assert.deepEqual(network,[]);
  console.log('ok   Two private lines, three passes each, automatic advance and stop');
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(240);
  assert.ok(await noScroll());
  await snapshot('phone-practice');
  await page.click('[data-nav="write"]');
  await button('bring-line').click();
  assert.ok(await noScroll());
  await snapshot('phone-import');
  const sample = readFileSync('public/audio/fingerstyle/5-5.mp3');
  await page.locator('#line-file').setInputFiles({name:'Test.mp3',mimeType:'audio/mpeg',buffer:sample});
  await page.waitForSelector('.line-status:has-text("First pass")');
  const detected = await page.inputValue('#line-text');
  assert.match(detected,/^A4:/);
  console.log('ok   iPhone layout and real A4 sampled guitar detected from local MP3',detected);
  await button('close-modal').click();
  await page.setViewportSize({width:1024,height:820});
  await page.click('[data-nav="practice"]');
  await button('next-piece').click();
  await page.waitForSelector('.practice-title:has-text("Clip B")');
  const original = await page.locator('.tab-fret').allTextContents();
  for (const key of [3,8,10,9]) {
    await page.locator('#key-reel span[data-tonic="' + key + '"]').nth(1).click();
    await page.waitForSelector('#key-reel[aria-valuenow="' + key + '"]');
  }
  await page.waitForTimeout(250); // wait for the roller to settle after touch scrolling
  assert.deepEqual(await page.locator('.tab-fret').allTextContents(),original);
  const fret = await page.locator('.tab-fret').first().evaluate(e => e.getBoundingClientRect().toJSON());
  await page.touchscreen.tap(fret.x + fret.width/2, fret.y + fret.height/2);
  await page.click('[data-note-edit="longer"]');
  await button('next-piece').click();
  await button('next-piece').click();
  await button('open-repertoire').click();
  await button('bring-line').click();
  await page.click('#copy-current');
  assert.equal(JSON.parse(await page.inputValue('#line-text')).notes[0].d,1);
  await button('close-modal').click();
  console.log('ok   Changing keys restores the original frets and practice edits survive switching pieces');
  await page.locator('[data-mode="turns"]').click();
  await button('ramp').click();
  const takes = [];
  await page.route('http://127.0.0.1:8787/**',async route=>{
    const r=route.request();
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Private-Network':'true','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
    if(r.method()==='OPTIONS') return route.fulfill({status:204,headers});
    if(r.url().endsWith('health')) return route.fulfill({headers,json:{ok:true,voices:['guitar'],profile:'test'}});
    takes.push(r.postDataJSON());
    await route.fulfill({headers,contentType:'audio/mpeg',body:sample});
  });
  await button('open-sound').click();
  await page.click(".studio-controls summary");
  await page.fill('#bridge-url','http://127.0.0.1:8787');
  await button('test-bridge').click();
  await page.waitForSelector('[data-set-voice="studio"][aria-pressed="true"]');
  await button('close-modal').click();
  await button('play').click();
  await page.waitForSelector('body.player-turn');
  assert.match(await status(),/50%/);
  await waitPass(2);
  assert.match(await status(),/55%/);
  await button('play').click();
  assert.deepEqual(takes.slice(0,3).map(x=>[x.tempo,x.mode]),[[120,'both'],[120,'chords'],[132,'both']]);
  console.log('ok   Bridge stub receives separate Listen, You and new-tempo plans');
  assert.deepEqual(issues,[]);
} catch (error) {
  await snapshot('failure');
  console.error(await page.locator('body').innerText().then(t=>t.slice(0,1100)));
  throw error;
} finally {
  await browser.close();
}

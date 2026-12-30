import { chromium, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import {mkdirSync} from 'node:fs';

const out = process.argv[2];
if (out) mkdirSync(out, {recursive:true});
const url = process.env.STRINGWORK_URL || pathToFileURL('dist/Stringwork.html').href;
const safari = process.env.WEBKIT === '1';
const browser = await (safari ? webkit.launch() : chromium.launch({channel:'chrome'}));
const page = await browser.newPage({viewport:{width:1133,height:744},hasTouch:true});
const errors = [];
page.on('pageerror',e => errors.push(e.message));
page.on('response',r=>{if(r.status() >= 400) errors.push(r.status() + ' ' + r.url())});
page.setDefaultTimeout(process.env.STRINGWORK_URL ? 25000 : 9000);
const snapshot = async name => { if(out) await page.screenshot({path:out+'/'+name+'.png'}); };
const title = () => page.locator('.card-title').innerText();
const pref = () => page.evaluate(()=>JSON.parse(localStorage.getItem('stringwork.prefs.v1')));
const click = (k,v) => page.locator('[data-'+k+'="'+v+'"]').first().click();
const act = v => click('act',v);
const vote = v => click('swipe',v);
const filter = v=>click('filter',v);
const swipe = async right => {
  const box = await page.locator('#discover-tab').boundingBox();
  const x=box.x+box.width/2,y=box.y+70;
  if(safari) {
    await page.mouse.move(x,y); await page.mouse.down();
    await page.mouse.move(x+(right?146:-146),y+4,{steps:10}); await page.mouse.up();
  } else {
    const s=await page.context().newCDPSession(page);
    for(let i=0;i<=10;i++) await s.send('Input.dispatchTouchEvent',{type:i===0?'touchStart':'touchMove',touchPoints:[{x:x+(right?15:-15)*i,y}]});
    await s.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await s.detach();
  }
};
await page.addInitScript(()=>{
  const start=AudioBufferSourceNode.prototype.start;
  window.strikes = [];
  AudioBufferSourceNode.prototype.start = function(...args) {
    window.strikes.push([this.buffer.duration,this.playbackRate.value]);
    return start.apply(this,args);
  };
});
try {
  await page.goto(url);
  assert.equal(await title(),'Late Turn');
  assert.equal(await page.locator('.sound-btn').innerText(), 'Connected nylon');
  await snapshot('feed');
  await act('play');
  await page.waitForFunction(()=>window.strikes.length>1);
  await swipe(true);
  await page.waitForFunction(()=>document.querySelector('.card-title').innerText!=='Late Turn');
  assert.equal((await pref()).progress['late-turn'].shelf,'repertoire');
  const before=await page.evaluate(()=>window.strikes.length);
  await page.waitForFunction(n=>window.strikes.length>n,before);
  await act('undo-swipe');
  assert.equal(await title(),'Late Turn');
  assert.deepEqual((await pref()).swipes,[]);
  assert.deepEqual((await pref()).tasteWeights,{});
  await swipe(false);
  assert.equal((await pref()).swipes[0].verdict,'pass');
  assert.notEqual(await title(),'Late Turn');
  await act('play');
  const pending = await title();
  await vote('later');
  assert.notEqual(await title(),pending);
  await filter('later'); assert.equal(await title(),pending);
  await vote('favourite');
  await page.waitForSelector('.done-card');
  await filter('repertoire');
  assert.ok((await page.locator('.shelf-item').innerText()).includes(pending));
  await page.reload(); await filter('repertoire');
  assert.equal(await page.locator('.shelf-item').count(),1);
  console.log('ok  Swipe on tab, continuous playback, undo, pass, Later, favourite, reload');
  await filter('speed'); await vote('pass');
  await page.waitForSelector('.done-card');
  await act('review-again');
  assert.ok((await title()).includes('Chromatic'));
  await filter('for-you');
  const seen = new Set();
  while(await page.locator('#swipe-card').count()){
    const t = await title(); assert.ok(!seen.has(t),t);
    seen.add(t); await vote('pass');
    assert.ok(seen.size<100);
  }
  assert.ok(seen.size>=9);
  await act('more-lines');
  await page.waitForSelector('#swipe-card');
  const variation = await title();
  await vote('like');
  await page.reload(); await filter('repertoire');
  assert.ok((await page.locator('.shelf-grid').innerText()).includes(variation));
  console.log('ok  No repeats, explicit replay, new variations saved as notes');
  await page.evaluate(()=>localStorage.clear());
  await page.reload();
  for(const [width,height] of [[744,1133],[390,844],[360,780]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(250);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    await snapshot('feed-'+width);
    const keep=await page.locator('[data-swipe="like"]').boundingBox();
    assert.ok(keep.y+keep.height<=height, JSON.stringify({width,height,keep}));
  }
  console.log('ok  All choices in view across iPad and phone sizes');
  {
    await act('open-sound'); await click('set-voice','electric'); await act('close-modal');
    const count=await page.evaluate(()=>window.strikes.length);
    await act('play');
    await page.waitForFunction(n=>window.strikes.length>n,count);
    await act('play');
    console.log('ok  Selected electric plays the same run');
  }
  assert.deepEqual(errors,[]);
} catch(e) {
  await snapshot('feed-failure');
  console.log(errors.slice(0,8), (await page.locator('#app').innerText()).slice(0,450));
  throw e;
} finally {await browser.close()}

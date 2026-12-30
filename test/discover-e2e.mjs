import { chromium, webkit } from 'playwright-core';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import {mkdirSync} from 'node:fs';

const out = process.argv[2];
if (out) mkdirSync(out, {recursive:true});
const url = process.env.STRINGWORK_URL || pathToFileURL('dist/Stringwork.html').href;
const safari = process.env.WEBKIT === '1';
const browser = await (safari ? webkit.launch() : chromium.launch({channel:'chrome',args:['--autoplay-policy=no-user-gesture-required']}));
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
const checkHome = async () => {
  // The saved setting and aria label can both be right while the visible
  // roller still shows the first cells on a cold WebKit load.
  await page.waitForFunction(() => {
    const reel = document.querySelector('#key-reel');
    if (!reel || reel.getAttribute('aria-valuetext') !== 'A') return false;
    const box = reel.getBoundingClientRect();
    const center = document.elementFromPoint(box.x + box.width/2, box.y + box.height/2);
    return center?.matches('#key-reel span.on') && center.innerText === 'A';
  });
};
const swipe = async (dx, dy = 0) => {
  const id = await page.locator('#swipe-card').getAttribute('data-id');
  const box = await page.locator('#discover-tab').boundingBox();
  const x=box.x+box.width/2, y=box.y+box.height/2;
  if(safari) {
    await page.mouse.move(x,y); await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:10}); await page.mouse.up();
  } else {
    const s=await page.context().newCDPSession(page);
    for(let i=0;i<=10;i++) await s.send('Input.dispatchTouchEvent',{type:i===0?'touchStart':'touchMove',touchPoints:[{x:x+dx*i/10,y:y+dy*i/10}]});
    await s.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await s.detach();
  }
  if (Math.abs(dx) > 60 || dy < -60) {
    await page.waitForFunction(previous => document.querySelector('#swipe-card')?.dataset.id !== previous, id);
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
  if (process.env.STRINGWORK_URL) {
    await page.route('**/*.css', async route => {
      await new Promise(resolve => setTimeout(resolve, 400));
      await route.continue();
    }, { times: 1 });
  }
  await page.goto(url);
  await checkHome();
  assert.equal(await title(),'Late Turn');
  assert.equal(await page.locator('.sound-btn').innerText(), 'Connected nylon');
  await snapshot('feed');
  await act('players');
  assert.equal(await page.locator('.player-list button').count(),15);
  assert.equal(await page.locator('.player-list em').count(),10);
  await page.setViewportSize({width:390,height:844});
  await snapshot('players');
  await page.locator('.player-list button').first().tap();
  assert.equal(await page.locator('.player-entry a').count(),3);
  assert.equal(await page.locator('.player-entry [data-pick-practice]').count(),2);
  assert.match(await page.locator('.player-entry').first().innerText(),/Brittany Haas/);
  await snapshot('notebook');
  await page.locator('#modal [data-act=players]').tap();
  assert.equal(await page.locator('.player-list em').count(),9);
  await page.setViewportSize({width:1133,height:744});
  await act('close-modal');
  if (safari) {
    await page.waitForFunction(() => window.strikes.length || document.getElementById('listen-hint')?.innerText.includes('Tap the card'));
    if (!await page.evaluate(() => window.strikes.length)) await page.locator('#discover-tab').tap();
  }
  await page.waitForFunction(()=>window.strikes.length>1);
  await swipe(10, 112);
  await swipe(-25);
  assert.equal(await title(), 'Late Turn');
  assert.equal((await pref())?.swipes.length ?? 0, 0);
  await swipe(146);
  await page.waitForFunction(()=>document.querySelector('.card-title').innerText!=='Late Turn');
  assert.equal((await pref()).progress['late-turn'].shelf,'repertoire');
  const before=await page.evaluate(()=>window.strikes.length);
  await page.waitForFunction(n=>window.strikes.length>n,before);
  await act('undo-swipe');
  assert.equal(await title(),'Late Turn');
  assert.deepEqual((await pref()).swipes,[]);
  assert.deepEqual((await pref()).tasteWeights,{});
  await swipe(5, -130);
  const loved = await pref();
  assert.equal(loved.progress['late-turn'].shelf, 'favourite');
  assert.equal(loved.tasteCount, 1);
  assert.equal(loved.swipes[0].verdict, 'favourite');
  assert.ok(loved.tasteWeights['skill:slide'] >= 2);
  assert.ok(loved.tasteWeights['player:Bryan Sutton'] >= 2);
  assert.ok(loved.tasteWeights['level:hard'] >= 2);
  await act('open-taste');
  assert.match(await page.locator('.taste-table').innerText(), /Slides/);
  await snapshot('loved');
  await act('close-modal');
  await act('undo-swipe');
  assert.equal(await title(), 'Late Turn');
  assert.deepEqual((await pref()).progress, {});
  assert.equal((await pref()).tasteCount, 0);
  await swipe(-146);
  assert.equal((await pref()).swipes[0].verdict,'pass');
  assert.notEqual(await title(),'Late Turn');
  assert.ok((await pref()).tasteWeights['style:country'] < 0);
  const pending = await title();
  await vote('later');
  assert.notEqual(await title(),pending);
  assert.equal((await pref()).tasteCount, 1);
  await filter('later'); assert.equal(await title(),pending);
  await vote('favourite');
  await page.waitForSelector('.done-card');
  await filter('repertoire');
  assert.ok((await page.locator('.shelf-item').innerText()).includes(pending));
  await page.reload(); await filter('repertoire');
  assert.equal(await page.locator('.shelf-item').count(),1);
  console.log('ok  Swipe on tab, continuous playback, undo, pass, Later, favourite, reload');
  await filter('for-you');
  await act('open-taste');
  await act('reset-taste');
  await act('cancel-reset');
  const preReset=await pref();
  assert.equal(preReset.tasteCount,2);
  await act('reset-taste');
  await act('confirm-reset');
  await act('close-modal');
  await page.reload();
  const reset = await pref();
  assert.deepEqual(reset.tasteWeights,{});
  assert.deepEqual(reset.progress,preReset.progress);
  assert.equal(reset.tasteCount,0);
  assert.deepEqual(reset.swipes,preReset.swipes);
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
  assert.ok(seen.size>=8);
  await act('undo-swipe');
  assert.equal(await page.locator('#swipe-card').count(),1);
  await vote('pass');
  await act('more-lines');
  await page.waitForSelector('#swipe-card');
  const variation = await title();
  await vote('like');
  for (let i=0; i<7; i++) await vote('pass');
  assert.equal(await page.locator('#swipe-card').count(),1);
  await page.reload(); await filter('repertoire');
  assert.ok((await page.locator('.shelf-grid').innerText()).includes(variation));
  console.log('ok  No repeats, explicit replay, new variations saved as notes');
  await page.evaluate(()=>localStorage.clear());
  await page.reload();
  for(const [width,height] of [[744,1133],[390,844],[320,640],[360,780],[375,667],[844,390],[390,844]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(250);
    await checkHome();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight));
    assert.equal(await page.locator('#swipe-card').count(), 1);
    for (const sel of ['[data-act="undo-swipe"]','[data-swipe=like]','[data-swipe=favourite]','[data-swipe=pass]','[data-swipe=later]']) {
      const b = await page.locator(sel).boundingBox();
      assert.ok(b.width>=44 && b.height>=44 && b.x>=0 && b.y>=0 && b.x+b.width<=width+1 && b.y+b.height<=height+1,JSON.stringify({width, height, sel,b}));
    }
    assert.ok(await page.locator('.filter-tabs').evaluate(t=>t.scrollWidth<=t.clientWidth+1),'filters at '+width);
    await snapshot('feed-'+width);
    const keep=await page.locator('[data-swipe="like"]').boundingBox();
    assert.ok(keep.y+keep.height<=height, JSON.stringify({width,height,keep}));
  }
  console.log('ok  All choices in view across iPad and phone sizes');
  {
    await act('score-next');
    assert.match(await page.locator('.score-pages span').innerText(),/^2/);
    await act('score-prev');
    await act('open-sound'); await click('set-voice','electric'); await act('close-modal');
    const count=await page.evaluate(()=>window.strikes.length);
    await act('play');
    await page.waitForFunction(n=>window.strikes.length>n,count);
    await act('play');
    await swipe(3,-106);
    await page.waitForFunction(() => document.querySelector('[data-act="play"]').innerText==='Stop');
    assert.equal((await pref()).swipes[0].verdict,'favourite');
    console.log('ok  Manual paging, electric playback, phone Love and auto-start from stopped');
  }
  {
    const setHidden = value => page.evaluate(hidden => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
    const strikes = () => page.evaluate(() => window.strikes.length);
    await setHidden(true);
    const initial = await strikes();
    await filter('for-you');
    assert.equal(await page.locator('[data-act="play"]').innerText(), 'Play');
    assert.equal(await strikes(), initial);
    await setHidden(false);
    await page.waitForFunction(n => window.strikes.length > n, initial);
    await act('play');
    const stopped = await strikes();
    await setHidden(true);
    await setHidden(false);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-act="play"]').innerText(), 'Play');
    assert.equal(await strikes(), stopped);
    console.log('ok  Opening in the background defers playback, and a manual stop stays stopped');
  }
  assert.deepEqual(errors,[]);
} catch(e) {
  await snapshot('feed-failure');
  console.log(errors.slice(0,8), (await page.locator('#app').innerText()).slice(0,450));
  throw e;
} finally {await browser.close()}

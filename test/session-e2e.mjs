import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { preview } from 'vite';
import { chromium, webkit } from 'playwright-core';

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const server = process.env.STRINGWORK_URL ? null : await preview({preview:{port:4204,host:'127.0.0.1'}});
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
  await page.addInitScript(()=>Object.defineProperty(navigator,'canShare',{value:()=>false}));
  await page.goto(url+'#discover');
  for (const vote of ['like','favourite']) {
    const id=await page.locator('#swipe-card').getAttribute('data-id');
    await page.locator('[data-swipe='+vote+']').tap();
    await page.waitForFunction(id=>document.querySelector('#swipe-card')?.dataset.id!==id,id);
  }
  const first=(await read()).swipes[0].id;
  await tap('open-taste');
  await tap('sync-choices');
  await snapshot('phone');
  const download=page.waitForEvent('download');
  await tap('send-picks');
  const buffer=readFileSync(await (await download).path());
  assert.equal(JSON.parse(buffer).choices.length,2);
  const pad=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
  pad.on('pageerror',e=>errors.push(e.message));
  pad.setDefaultTimeout(process.env.STRINGWORK_URL ? 25000 : 8000);
  const act=a=>pad.locator('[data-act="'+a+'"]').first().tap();
  await pad.goto(url+'#repertoire');
  for(let n=0;n<2;n++){
    await act('sync-choices');
    const chooser=pad.waitForEvent('filechooser');
    await act('load-picks');
    await (await chooser).setFiles({name:'picks.json',mimeType:'application/json',buffer});
    await pad.locator('#modal').waitFor({state:'hidden'});
    assert.equal(await pad.locator('.from-like').count(),2);
  }
  for(const width of [320,390,820]){
    await pad.setViewportSize({width,height:width===820?1180:844});
    assert(await pad.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(out) await pad.screenshot({path:out+'/saved-'+width+'.png'});
  }
  await pad.locator('.from-like[data-lick="'+first+'"]').tap();
  for(let n=1;n<=3;n++){
    await pad.locator('.review-nav').getByText('Daily session · '+n+' of 3').waitFor();
    await pad.locator('[data-act=play]').filter({hasText:'Stop'}).first().waitFor();
    if(n<3) await act('next-piece');
  }
  assert.match(await pad.locator('.practice-title').innerText(),/variation/);
  if(out) await pad.screenshot({path:out+'/variation.png'});
  await act('save-blend');
  await pad.reload();
  const saved=await pad.evaluate(()=>JSON.parse(localStorage.getItem('stringwork.prefs.v1')));
  assert.equal(saved.swipes.length,2);
  assert(saved.customLicks.some(l=>l.id.startsWith('blend-') && saved.progress[l.id].shelf==='repertoire'));
  assert.deepEqual(errors,[]);
  console.log('Two-device merge, repeat import, session playback, variation save passed.');
} finally {
  await browser.close();
  if(server) await server.close();
}

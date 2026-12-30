import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { preview } from 'vite';
import { chromium, webkit } from 'playwright-core';

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const server = process.env.STRINGWORK_URL ? null : await preview({preview:{port:4202,host:'127.0.0.1'}});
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
const ink = key=>page.locator('[data-ink="'+key+'"]').tap();
const count = n=>page.waitForFunction(n=>document.querySelectorAll('.ink-layer path').length===n,n);
const svg=page.locator('#practice-tab svg');
const mark=async(pointerType='pen')=>svg.evaluate((el,pointerType)=>{
  const fret=el.querySelectorAll('.tab-fret')[5];
  const matrix=el.getScreenCTM();
  for(let i=0;i<=32;i++){
    const angle=i*Math.PI/16;
    const p=new DOMPoint(+fret.getAttribute('x')+14*Math.cos(angle),+fret.getAttribute('y')-5.5+14*Math.sin(angle)).matrixTransform(matrix);
    el.dispatchEvent(new PointerEvent(i===0?'pointerdown':i===32?'pointerup':'pointermove',
      {pointerId:12,pointerType,clientX:p.x,clientY:p.y,bubbles:true,cancelable:true}));
  }
},pointerType);
const check=async()=>{
  await count(1);
  assert(await svg.evaluate(el=>{
    const fret=el.querySelectorAll('.tab-fret')[5], ink=el.querySelector('.ink-layer path').getBBox();
    return Math.abs(ink.x+ink.width/2-fret.getAttribute('x'))<1.5 &&
      Math.abs(ink.y+ink.height/2-fret.getAttribute('y')+5.5)<1.5;
  }));
};
try {
  await page.setViewportSize({width:820,height:1180});
  await page.goto(url+'#patterns');
  await page.waitForSelector('.patterns svg');
  await page.evaluate(()=>document.fonts.ready);
  await tap('pattern-save');
  await ink('draw');
  await mark('touch');
  await count(0);
  await svg.evaluate(el=>el.style.transform='scale(1.2)');
  await mark();
  await check();
  await svg.evaluate(el=>el.style.transform='');
  await check();
  await snapshot('ipad');
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(300);
  await check();
  await snapshot('phone');
  await page.setViewportSize({width:1180,height:820});
  await page.waitForTimeout(250);
  await check();
  await page.locator('#key-reel span[data-tonic="8"]').nth(1).tap();
  await page.waitForTimeout(300);
  await check();
  await ink('hide');
  await count(0);
  await ink('hide');
  await check();
  await ink('draw');
  await ink('4');
  await mark();
  await count(0);
  await ink('undo');
  await check();
  await ink('finger');
  await ink('3');
  await svg.tap({position:{x:84,y:72}});
  await count(2);
  assert.equal(await page.locator('.ink-layer path').last().getAttribute('stroke-width'),'15');
  await ink('clear');
  await count(0);
  await ink('undo');
  await count(2);
  await page.locator('[data-act=pattern-line]').nth(1).tap();
  await count(0);
  await page.reload();
  await count(2);
  await tap('repertoire');
  await page.locator('.due-entry[data-lick="pattern-0-0-0"]').tap();
  await count(2);
  await tap('open-sound');
  const download=page.waitForEvent('download');
  await tap('export-backup');
  const file=await (await download).path();
  assert.equal(JSON.parse(readFileSync(file,'utf8')).drawings['pattern-0-0-0'].length,2);
  await page.reload();
  await count(2);
  await ink('draw');
  await ink('clear');
  await count(0);
  await tap('open-sound');
  const chooser=page.waitForEvent('filechooser');
  await tap('import-backup');
  await (await chooser).setFiles({name:'private.json',mimeType:'application/json',buffer:readFileSync(file)});
  await count(2);
  assert.deepEqual(errors,[]);
  console.log('Ink passed: pen, touch, reflow, key, hide, undo, eraser, clear, isolation, reload, review, backup');
} finally {
  await browser.close();
  await server?.close();
}

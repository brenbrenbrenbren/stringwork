// Optional integration test. Requires an installed and configured local Bovo patch.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright-core';

const host = spawn(process.env.STUDIO_PYTHON || '.local/venv/bin/python',
  ['server/studio-bridge.py', '--player', '--port', '0'], {stdio:['ignore','pipe','inherit']});
let browser;
try {
  const output = createInterface({input:host.stdout});
  const invitation = await new Promise((resolve,reject) => {
    const timeout = setTimeout(()=>reject(new Error('Studio start timed out')),30000);
    const done = line => {clearTimeout(timeout);resolve(line)};
    output.on('line',line=>{if(line.startsWith('http://127.0.0.1:')) done(line)});
    host.once('close',()=>{clearTimeout(timeout);reject(new Error('Bovo could not start'))});
  });
  const base = new URL(invitation).origin;
  assert.equal((await fetch(base+'/health')).status,403);
  assert.equal((await fetch(base+'/render',{method:'POST'})).status,403);
  browser = await (process.env.WEBKIT ? webkit.launch() : chromium.launch({channel:'chrome'}));
  const page = await browser.newPage({viewport:{width:1133,height:744},hasTouch:true});
  const errors = [];
  page.on('requestfailed',r=>errors.push(r.failure().errorText));
  const plans = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{
    if (r.status()>=400) errors.push(new URL(r.url()).pathname + ' ' + r.status());
    if (r.url()===base+'/render') plans.push(r.request().postDataJSON());
  });
  await page.addInitScript(()=>{
    const start=AudioBufferSourceNode.prototype.start;
    window.takes=[];
    AudioBufferSourceNode.prototype.start=function(...args){
      window.takes.push({duration:this.buffer.duration,
        audible:this.buffer.getChannelData(0).some(x=>Math.abs(x)>.01)});
      return start.apply(this,args);
    };
  });
  await page.goto(invitation);
  assert.equal(page.url(), base+'/#bovo');
  assert.equal(await page.locator('.sound-btn').innerText(),'Bovo violin');
  assert.deepEqual(await page.evaluate(async ()=> (await (await fetch('/health')).json()).voices),['violin']);
  const play = () => page.click('[data-act="play"]');
  await play();
  await page.waitForFunction(()=>window.takes.length>0,null,{timeout:10000});
  await play();
  const first=await page.evaluate(()=>window.takes[0]);
  assert.ok(first.audible && Math.abs(first.duration-16*60/104)<.04);
  assert.equal(plans[0].notes.length,30);
  assert.equal(plans[0].voice,'violin');
  await page.click('[data-act="card-speed"]');
  await play();
  await page.waitForFunction(()=>window.takes.length>1,null,{timeout:10000});
  await play();
  const second=await page.evaluate(()=>window.takes[1]);
  assert.ok(second.audible && Math.abs(second.duration-16*60/78)<.04);
  assert.deepEqual(plans[0].notes,plans[1].notes);
  assert.equal(plans[1].tempo,78);
  await page.click('[data-swipe="pass"]');
  assert.notEqual(await page.locator('.card-title').innerText(),'Late Turn');
  // Discover starts the next line automatically. Check the actual render
  // and pitches, even if the card caption explains a different preference.
  await page.waitForFunction(()=>window.takes.length>2,null,{timeout:15000});
  await play();
  assert.equal(plans[2].voice,'violin');
  assert.ok(await page.evaluate(() => window.takes[2].audible));
  assert.ok(plans[2].notes.every(n=>n.spots.every(sp=>[40,45,50,55,59,64][sp.s]+sp.f>=55)));
  assert.deepEqual(errors,[]);
  console.log('ok  Paired Bovo, both tempi, exact note plan, render lengths and next playable line');
} finally {
  if (browser) await browser.close();
  if (host.exitCode===null && !host.killed) {
    const closed=once(host,'close');
    host.kill('SIGTERM');
    await closed;
  }
}

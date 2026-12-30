import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright-core';
import { preview } from 'vite';
const server=process.env.STRINGWORK_URL?null:await preview({preview:{port:4207,host:'127.0.0.1'}});
const url=process.env.STRINGWORK_URL || 'http://127.0.0.1:'+server.httpServer.address().port+'/';
const browser=await (process.env.WEBKIT?webkit.launch():chromium.launch({channel:'chrome'}));
const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
const tap=id=>page.locator('[data-act="'+id+'"]').first().tap();
page.setDefaultTimeout(15000);
let downloads=0;
const errors=[];
page.on('request',r=>{if(r.url().endsWith('/playing.mp3')) downloads++;});
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.addInitScript(()=>{
    const start=AudioBufferSourceNode.prototype.start;
    window.touches=[];
    window.live=new Set();
    AudioBufferSourceNode.prototype.start=function(...args){
      if(Math.abs(this.buffer.duration-.19)<.001){
        window.touches.push(this.context.currentTime);
        window.live.add(this);
        this.addEventListener('ended',()=>window.live.delete(this));
      }
      return start.apply(this,args);
    };
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
      const context=new AudioContext();
      return context.createMediaStreamDestination().stream;
    }}});
  });
  await page.goto(url+'#connected');
  await tap('open-sound');
  const toggle=page.locator('[data-act=playing-noises]');
  assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  await page.locator('#noise-level').evaluate(el=>{el.value='.55'; el.dispatchEvent(new Event('input',{bubbles:true}));});
  await tap('playing-noises');
  await page.reload();
  await tap('open-sound');
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('#noise-level').inputValue(),'0.55');
  await tap('close-modal');
  const count=downloads;
  await tap('play');
  await page.waitForTimeout(1200);
  assert.equal(downloads,count);
  assert.equal(await page.evaluate(()=>touches.length),0);
  await tap('open-sound');
  await tap('playing-noises');
  await tap('close-modal');
  await page.waitForFunction(()=>touches.length>=4);
  assert.equal(downloads,count+1);
  await tap('listen');
  await page.locator('.coach').waitFor();
  await page.waitForFunction(()=>!live.size);
  const before=await page.evaluate(()=>touches.length);
  await page.waitForTimeout(1400);
  assert.equal(await page.evaluate(()=>touches.length),before);
  await tap('listen-stop');
  assert.deepEqual(errors,[]);
  console.log('Playing noises: saved level, disabled playback, one lazy fetch, scheduled noises stopped before Listen.');
}finally{await browser.close();await server?.close();}

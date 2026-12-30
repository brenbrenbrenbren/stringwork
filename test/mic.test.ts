import {expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {GuitarMeter, type Frame} from '../src/audio/guitar-meter';
import {matchPlaying,judgeRep,type Phrase} from '../src/audio/judge';
import {calibrate} from '../src/audio/calibration';
import {listenStory,logListen} from '../src/ui/listen-history';
import {defaultPreferences} from '../src/ui/store';
import {STARTER_REPERTOIRE} from '../src/core/repertoire';
import {transposeLickToTonic} from '../src/core/writer';
import {PATTERNS} from '../src/core/patterns';

const phrase:Phrase={tempo:100,beats:4,loop:[0,4],notes:[0,2,4,5].map((f,at)=>({
  at,d:.9,spots:[{s:5,f}],how:at===1?'hammer':at===2?'slide':undefined
}))};
it('accepts small delays and a weak returning tail without forgiving a missing fret',()=>{
  const played=[64,66,68,69].map((midi,i)=>({midi,time:i*.6+[0,.16,.17,.12][i],relative:1,length:.4,strength:1,fresh:true}));
  played.push({...played[0],time:.51,strength:.4});
  expect(matchPlaying(phrase,played).grade).toBe('clean');
  expect(matchPlaying(phrase,played.filter(a=>a.midi!==68)).grade).toBe('miss');
});
it('transposes accidentals and chords without changing the stored cue',()=>{
  const side=STARTER_REPERTOIRE.find(l=>l.id==='side-light')!;
  expect(transposeLickToTonic(side,7).teaches).toContain('high D hang over C.');
  expect(side.teaches).toContain('high E hang over D.');
  const steel=STARTER_REPERTOIRE.find(l=>l.id==='still-point')!;
  expect(transposeLickToTonic(steel,7).teaches).toContain('high G still as B moves up to C.');
  const sixths=STARTER_REPERTOIRE.find(l=>l.teaches.includes('F#m7'))!;
  expect(transposeLickToTonic(sixths,7).teaches).toContain('Em7 and Cadd9');
});
it('compares weeks by pattern and player and replaces a corrected grade',()=>{
  const p=defaultPreferences(),now=Date.now(),line=STARTER_REPERTOIRE[0];
  logListen(p,line,now-8*86400000,false);
  logListen(p,line,now,false);
  logListen(p,line,now,true);
  logListen(p,PATTERNS.find(l=>l.id==='pattern-4-1-3')!,now-10,true);
  expect(listenStory(p,now)).toMatch(/Bryan Sutton.*1\/1.*0\/1/);
  expect(listenStory(p,now)).toContain('Triads · lower strings');
  expect(p.listenLog).toHaveLength(3);
});
it('checks three distinct notes, input level and click latency independently',()=>{
  const frames:Frame[]=Array.from({length:600},(_,i)=>({
    time:i*.01,level:i<260?.001:.05,clipped:false,tones:i<260?[]:[{midi:55+Math.floor((i-260)/115),amp:.03}],
    flux:0,click:i%65===10?.02:0,
  }));
  expect(calibrate(frames,2.6)).toMatchObject({level:.05,delay:expect.closeTo(.094,2)});
  expect(calibrate(frames.map(f=>({...f,click:0})),2.6)).toMatchObject({delay:undefined});
  expect(calibrate(frames.map(f=>({...f,tones:[]})),2.6)).toMatch(/three different/);
});

// Use the project's actual CC0 nylon recordings. No generated tones or network access.
it.skipIf(!process.env.GUITAR_TEST)('scores recorded nylon with noise, overlap, delayed and softer attacks',()=>{
  const rate=12000;
  for(const bank of ['fingerstyle','picked']){
    const audio=[0,2,4,5,7].map(f=>{
      const data=execFileSync('ffmpeg',['-v','error','-i','public/audio/'+bank+'/5-'+f+'.mp3','-ar',String(rate),'-ac','1','-f','f32le','-']);
      return new Float32Array(data.buffer,data.byteOffset,data.length/4);
    });
    for(const wrong of [false,true]) for(const delay of [.035,.12]){
      let seed=23;
      const samples=Float32Array.from({length:rate*6},()=>((seed=seed*16807%2147483647)/2147483647-.5)*.002);
      for(let i=0;i<4;i++){
        const start=Math.round((2.4+delay+i*.6+[0,.06,-.03,.09][i])*rate);
        const source=audio[wrong && i===2?4:i];
        for(let j=0;j<rate*.94;j++){
          const gain=(i===1?.32:1)*Math.min(1,(.94-j/rate)*4)*(i===1?Math.min(1,j/500):1);
          samples[start+j]+=source[j]*gain;
        }
      }
      const result=judgeRep(phrase,new GuitarMeter(rate).push(samples,0),2.4,delay);
      expect.soft(result.grade,JSON.stringify({bank,delay,wrong,result})).toBe(wrong?'miss':'clean');
    }
  }
});

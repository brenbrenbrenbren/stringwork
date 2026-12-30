import { expect, it } from 'vitest';
import { clickDelay, judgeRep, matchPlaying, type Phrase } from '../src/audio/judge';
import { GuitarMeter, type Frame } from '../src/audio/guitar-meter';

const plan: Phrase = {
  tempo: 100, loop: [4,8], beats: 4,
  notes: [0,4,5,6,7].map((at,i)=>({ at, d:.7, spots:[{ s:5, f:[2,0,2,2,5][i] }] })),
};
const attack = (midi:number, time:number) => ({ midi,time,fresh:true,strength:1,relative:1,length:.25 });
const played = [attack(64,0),attack(66,.6),attack(66,1.2),attack(69,1.8)];

it('uses the active loop, preserves order and requires a new attack for a repeated pitch',()=>{
  expect(matchPlaying(plan,played)).toEqual({grade:'clean',marks:[]});
  expect(matchPlaying(plan,[played[0],played[2],played[3]])).toEqual({
    grade:'miss',marks:[{midi:66,at:5,kind:'missed'}],
  });
  expect(matchPlaying(plan,[attack(66,0),attack(64,.6),...played.slice(2)]).grade).toBe('miss');
  expect(matchPlaying(plan,[...played,attack(61,.32)])).toMatchObject({grade:'miss',marks:[{kind:'extra'}]});
});

it('marks a rush after a rest and a late note on the correct frets',()=>{
  const rested = {...plan,notes:plan.notes.filter(n=>n.at!==5)};
  expect(matchPlaying(rested,[played[0],attack(66,1),attack(69,2)])).toEqual({
    grade:'miss',marks:[{midi:66,at:6,kind:'early'},{midi:69,at:7,kind:'late'}],
  });
});

it('checks both voices of a double stop',()=>{
  const double = structuredClone(plan);
  double.notes[1].spots.push({s:4,f:2});
  expect(matchPlaying(double,played)).toMatchObject({grade:'miss',marks:[{at:4,midi:61}]});
  expect(matchPlaying(double,[...played,attack(61,.02)]).grade).toBe('clean');
});

it('measures click leakage without aligning away a rushed first note',()=>{
  const frames:Frame[]=Array.from({length:500},(_,i)=>({
    time:i*.01,level:0,clipped:false,tones:[],flux:0,click:i%60===11 ? .01 : 0,
  }));
  expect(clickDelay(frames,2.4,.6,4,.01)).toBeCloseTo(.104);
  expect(judgeRep(plan,frames,2.4).grade).toBe('unclear');
});

it('withholds judgment on steady noise, silence, clipping and dropouts',()=>{
  const rate=12000;
  let seed=999;
  const samples=Float32Array.from({length:rate*6},()=>((seed=seed*16807%2147483647)/2147483647-.5)*.03);
  const frames=new GuitarMeter(rate).push(samples,0);
  expect(judgeRep(plan,frames,2.4).grade).toBe('unclear');
  expect(judgeRep(plan,frames.map(f=>({...f,clipped:true})),2.4)).toMatchObject({message:expect.stringContaining('overloaded')});
  expect(judgeRep(plan,frames.filter(f=>f.time<3||f.time>3.3),2.4)).toMatchObject({message:expect.stringContaining('dropped')});
  expect(judgeRep(plan,new GuitarMeter(rate).push(samples.fill(0),0),2.4).grade).toBe('unclear');
});

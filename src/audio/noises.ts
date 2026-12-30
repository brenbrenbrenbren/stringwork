import type { Stroke } from './connected';
import { sampleBytes } from './samples';

type Touch = {time:number; kind:'pick'|'lift'|'shift'; weight:number; rate:number; slot:number};

// Work from completed string gestures. A linked hammer, pull or slide is
// still one pluck and one release, even across a bar line.
export function playingTouches(strokes:Stroke[], duration:number, turn:number) {
  const touches:Touch[]=[];
  let lastFret=0, lastFretted=-Infinity;
  // A second pick on an unchanged fret does not lift the fretting finger.
  const following=new Map<Stroke,Stroke>(), previous=new Map<number,Stroke>();
  for(const stroke of strokes){
    const prior=previous.get(stroke.string);
    if(prior) following.set(prior,stroke);
    previous.set(stroke.string,stroke);
  }
  const last={pick:-Infinity,lift:-Infinity,shift:-Infinity};
  function add(kind:Touch['kind'],time:number,weight:number,rate=1){
    const base={pick:0,lift:2,shift:4}[kind];
    const i=touches.length+turn;
    touches.push({time:Math.max(0,time),kind,weight,rate:rate*(.96+(i*7%11)*.008),slot:base+(i%2)});
  }
  for(const s of strokes){
    const impact=s.gain*Math.min(1,s.velocity);
    if(!s.entry) add('pick',s.start,impact*.13);
    const root=s.fret??0;
    const fret=root+(s.entry?.frets??0);
    if(fret && lastFret && Math.abs(fret-lastFret)>=4 && s.start-lastFretted>.065 && s.start-lastFretted<1.4)
      add('shift',s.start-.095,impact*.13,fret>lastFret?1.05:.88);
    if(fret){lastFret=fret;lastFretted=s.start;}
    for(const m of s.moves??[]){
      if(m.how==='slide') add('shift',s.start+m.at-.075,m.gain*m.velocity*.18,m.frets>0?1:.86);
      lastFret=root+m.frets;
      lastFretted=s.start+m.at;
    }
    const end=s.start+s.hold;
    const finalFret=root+(s.moves?.at(-1)?.frets??s.entry?.frets??0);
    const next=following.get(s);
    if(next && next.fret===finalFret && next.start-end<.09) continue;
    if(finalFret>0 && s.hold>.11)
      add('lift',Math.min(duration-.045,end-.012),impact*(s.hold>.38 ? .15 : .09));
  }
  // One hand motion per chord. Keep fast runs clear of repeated chatter.
  return touches.sort((a,b)=>a.time-b.time).filter(t=>{
    if(t.time-last[t.kind]<({pick:.095,lift:.235,shift:.44})[t.kind]) return false;
    last[t.kind]=t.time;
    return true;
  });
}

let pending:Promise<void>|undefined;
let clips:AudioBuffer[]=[];
export function warmTouches(c:AudioContext){
  pending??=sampleBytes('audio/playing.mp3').then(bytes=>c.decodeAudioData(bytes)).then(bank=>{
    const rate=bank.sampleRate;
    // Allow for decoder padding on devices that ignore gapless metadata.
    const samples=bank.getChannelData(0);
    const delay=Math.max(0,Math.min(.06,samples.findIndex(x=>Math.abs(x)>.01)/rate-.010));
    clips=Array.from({length:6},(_,i)=>{
      const clip=c.createBuffer(1,Math.round(rate*.19),rate);
      const start=Math.round((i*.24+delay+.007)*rate);
      clip.copyToChannel(samples.subarray(start,start+clip.length),0);
      return clip;
    });
  }).catch(()=>{pending=undefined;}); // Optional layer must never block a lick.
}
export function playTouch(c:AudioContext,output:AudioNode,t:Touch,when:number,level:number){
  const buffer=clips[t.slot];
  if(!buffer || !level) return;
  const node=new AudioBufferSourceNode(c,{buffer,playbackRate:t.rate});
  node.connect(new GainNode(c,{gain:level*t.weight})).connect(output);
  node.start(when);
  return node;
}

import {clickDelay} from './judge';
import {findAttacks, type Frame} from './guitar-meter';

export type Calibration={level:number; noise:number; delay?:number};
const key='stringwork.mic.v1';
export function profile():Calibration|undefined {
  try { return JSON.parse(localStorage.getItem(key) || 'null') || undefined; } catch { return; }
}
export function calibrate(frames:Frame[],start:number):Calibration|string {
  const room=frames.filter(f=>f.time<start-.18);
  const notes=frames.filter(f=>f.time>=start-.1);
  if(room.length<70 || notes.length<140 || frames.some((f,i)=>i && f.time-frames[i-1].time>.05))
    return 'Input interrupted. Try the check again.';
  const noise=room.map(f=>f.level).sort((a,b)=>a-b)[Math.floor(room.length*.6)];
  const level=Math.max(...notes.map(f=>f.level));
  if(notes.some(f=>f.clipped)) return 'Input too loud. Move a little farther away.';
  if(level<.00065) return 'Too quiet. Move the iPad closer to the guitar.';
  if(level<noise*5) return 'Room noise is covering the notes. Move closer or find a quieter spot.';
  const heard=findAttacks(notes,Math.max(noise*1.7,level*.035));
  if(new Set(heard.filter(a=>a.length>.075 && a.relative>.5).map(a=>a.midi)).size<3)
    return 'Play three different strings, one at a time. Try G, B, then high E.';
  const delay=clickDelay(room,start,.65,4,-1);
  return {level,noise,delay:delay<0?undefined:delay};
}
export function summary(p:Calibration){
  return 'Guitar '+Math.round(20*Math.log10(p.level))+' dBFS · '+
    (p.delay===undefined?'Click too faint to measure delay. Using device timing.':Math.round(p.delay*1000)+' ms measured delay');
}
export function saveCheck(p:Calibration){
  try { localStorage.setItem(key,JSON.stringify(p)); return summary(p); }
  catch { return summary(p)+' · Could not save on this device.'; }
}

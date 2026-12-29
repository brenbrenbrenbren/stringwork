import { PitchDetector } from 'pitchy';
import { type PitchedNote } from '../core/import';

// A starting point for a short, isolated sung or picked line. Snap to sixteenths
// at the supplied tempo. Never send a recording to a server.
export function detectMelody(samples: Float32Array, rate: number, tempo: number): PitchedNote[] {
  if (samples.length / rate > 60) throw new Error('Choose up to a minute of solo playing.');
  const size = 2 ** Math.round(Math.log2(rate * .046));
  const detector = PitchDetector.forFloat32Array(size);
  const hop = Math.round(rate / 100);
  const frames: {midi: number; energy: number}[] = [];
  let peak = 0;
  for (let i = 0; i + size <= samples.length; i += hop) {
    const window = samples.subarray(i, i + size);
    const [hz, clarity] = detector.findPitch(window, rate);
    const midi = Math.round(69 + 12 * Math.log2(hz/440));
    let power = 0;
    for (const x of window) power += x * x;
    peak = Math.max(peak, power);
    frames.push({midi: clarity > .86 && midi >= 40 && midi <= 76 ? midi : 0, energy: power});
  }
  const notes: PitchedNote[] = [];
  const grid = (i: number) => Math.round(i * hop / rate * tempo / 60 * 4) / 4;
  let first = -1;
  for (let i = 0; i < frames.length;) {
    const {midi,energy} = frames[i];
    if (!midi || energy < peak * .001) { i++; continue; }
    let end = i + 1;
    let quietest = energy;
    for (; end < frames.length; end++) {
      const f = frames[end];
      if (f.energy < peak * .0003 || (end - i > 6 && f.energy > quietest * 8)) break;
      if (f.midi !== midi && frames[end + 1]?.midi !== midi && frames[end + 2]?.midi !== midi) break;
      quietest = Math.min(quietest, f.energy);
    }
    if (end - i >= 5) {
      if (first < 0) first = i;
      const at = grid(i-first);
      const d = Math.max(.25, grid(end-first)-at);
      const prev = notes.at(-1);
      if (prev && prev.at === at) notes.pop();
      else if (prev && prev.at + prev.d > at) prev.d = at - prev.at;
      notes.push({at, d, midi});
    }
    i = end;
  }
  if (!notes.length) throw new Error('No clear guitar-range notes detected. Try a single unaccompanied melody.');
  return notes;
}

export function melodyText(notes: PitchedNote[]): string {
  const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const words: string[] = [];
  let end = 0;
  for (const n of notes) {
    if (n.at > end) words.push('R:' + (n.at-end));
    words.push(names[n.midi%12] + String(Math.floor(n.midi/12)-1) + ':' + n.d);
    end = n.at+n.d;
  }
  return words.join(' ');
}

import { pitch } from '../core/theory';
import type { NoteEvent } from '../core/types';
import { findAttacks, type Attack, type Frame } from './guitar-meter';

export interface Phrase {
  notes: NoteEvent[];
  loop: [number, number];
  beats: number;
  tempo: number;
}

export interface Mark {
  at: number;
  midi: number;
  kind: 'missed' | 'early' | 'late' | 'extra';
}

export type Verdict = { grade: 'clean' | 'miss'; marks: Mark[] } | { grade: 'unclear'; message: string };

function median(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

// Estimate speaker → mic round trip using only the count-in, never by
// moving the player's first note onto the beat. With headphones the clicks
// may be inaudible to the mic, so fall back to the device latency estimate.
export function clickDelay(frames: Frame[], start: number, beat: number, beats: number, fallback: number) {
  const delays: number[] = [];
  const floor = median(frames.map(f => f.click));
  for (let i = beats; i > 0; i--) {
    const target = start - i * beat;
    const nearby = frames.filter(f => f.time >= target && f.time < target + Math.min(.32, beat * .8));
    const top = nearby.reduce((a,b) => b.click > (a?.click ?? 0) ? b : a, undefined as Frame | undefined);
    if (top && top.click > Math.max(.00008, floor * 4, top.level * .15)) delays.push(top.time - target - .006);
  }
  const latency = median(delays);
  return delays.filter(t => Math.abs(t-latency) <= .025).length >= 2 ? Math.max(0, latency) : fallback;
}

export function targets(plan: Phrase) {
  const beat = 60 / plan.tempo;
  return plan.notes.filter(n => n.at >= plan.loop[0] && n.at < plan.loop[1])
    .flatMap(n => n.spots.map(spot => ({
      at: n.at, midi: pitch(spot), time: (n.at - plan.loop[0]) * beat,
      connected: !!n.how, slide: n.how === 'slide' || !!n.scoop,
    }))).sort((a,b) => a.time - b.time);
}

export function matchPlaying(plan: Phrase, attacks: Attack[]): Verdict {
  const expected = targets(plan);
  const beat = 60 / plan.tempo;
  const marks: Mark[] = [];
  const times = [...new Set(expected.map(n => n.time))];
  const remaining = new Set(attacks);
  const matched = new Map<typeof expected[number], Attack>();
  // Match the closest attacks first. One pluck cannot earn two frets,
  // even when the same note repeats or rings through a rest.
  const pairs = expected.flatMap(n => attacks
    // Reject a brief, weak resonance riding a much stronger sustained
    // attack. A real soft transition can still qualify on persistence.
    .filter(a => !(a.length<.09 && a.relative<.6 && attacks.some(b=>
      Math.abs(b.time-a.time)<.04 && b.length>.14 && b.strength>a.strength*3)))
    .filter(a => a.midi === n.midi && Math.abs(a.time - n.time) <= Math.min(.36, beat * .7))
    .map(a => ({ n, a, diff: Math.abs(a.time - n.time) })));
  for (const { n, a } of pairs.sort((a,b) => a.diff - b.diff)) {
    if (!remaining.has(a) || matched.has(n)) continue;
    matched.set(n, a);
    remaining.delete(a);
  }
  let lastTime = -Infinity, lastBeat = -Infinity;
  for (const n of expected) {
    const a = matched.get(n);
    const i = times.indexOf(n.time);
    const gap = Math.min(n.time - (times[i-1] ?? -Infinity), (times[i+1] ?? Infinity) - n.time);
    const tolerance = Math.min(.15, Math.max(.085, .22 * beat), .49 * gap);
    const delta = a ? a.time - n.time : 0;
    const outOfOrder = a && n.at !== lastBeat && a.time <= lastTime;
    const kind = !a || outOfOrder ? 'missed' : delta < -tolerance ? 'early'
      : delta > tolerance + Math.min(.16 * gap, n.connected || n.slide ? .065 : .035) ? 'late' : null;
    if (kind) marks.push({ at: n.at, midi: n.midi, kind });
    if (a) {
      lastTime = n.at === lastBeat ? Math.max(lastTime, a.time) : a.time;
      lastBeat = n.at;
    }
  }

  for (const a of remaining) {
    // Ignore the tail of a ringing note, brief slide intermediates and
    // weak sympathetic vibrations. A clear extra attack still breaks a rep.
    if (Array.from(matched.values()).some(b=>b.midi===a.midi && a.time>b.time &&
        a.time-b.time<b.length+.24 && a.strength<b.strength*.65)) continue;
    if (a.relative < .64 || a.length < .065 || !a.fresh) continue;
    const nearest = expected.reduce((p,n) => Math.abs(n.time-a.time) < Math.abs(p.time-a.time) ? n : p);
    if (marks.some(m => m.at === nearest.at) || (nearest.slide && Math.abs(nearest.time - a.time) < .12)) continue;
    if (attacks.some(b => a.time > b.time && a.time - b.time < 1.2 && a.strength < b.strength * .18)) continue;
    if (Array.from(matched.values()).some(b => {
      const age = a.time - b.time;
      return Math.abs(age) < .108 || (age > 0 && age < b.length + .14 && a.strength < b.strength * .48);
    })) continue;
    marks.push({ at: nearest.at, midi: nearest.midi, kind: 'extra' });
  }
  return { grade: marks.length ? 'miss' : 'clean', marks };
}

const unclear = (message: string): Verdict => ({ grade: 'unclear', message });

export function judgeRep(plan: Phrase, frames: Frame[], start: number, fallbackDelay = .045, reference?:number): Verdict {
  const expected = targets(plan);
  if (!expected.length) return unclear('No notes in this loop. Select a bar with notes.');
  const beat = 60 / plan.tempo;
  const length = (plan.loop[1] - plan.loop[0]) * beat;
  const calibration = frames.filter(f => f.time < start - .18);
  const delay = clickDelay(calibration, start, beat, plan.beats, fallbackDelay);
  const origin = start + delay;
  const play = frames.filter(f => f.time >= origin - .25 && f.time < origin + length + .09);
  if (calibration.length < 12 || !play.length || play[0].time > origin - .08 ||
      play.at(-1)!.time < origin + length - .06 || play.some((f,i) => i && f.time - play[i-1].time > .045)) {
    return unclear('The mic dropped out. Try another rep.');
  }
  if (play.filter(f => f.clipped).length > play.length * .025) return unclear('Mic overloaded. Move a little farther away.');
  const room = median(calibration.map(f => f.level));
  const peak = play.reduce((p,f) => Math.max(p, f.level), 0);
  if (peak < .00045) return unclear('Too quiet. Move the mic closer to your guitar.');
  if (peak < room * 4) return unclear('Room noise is masking the guitar. Try a quieter spot.');
  // Suppress persistent room pitches only up to their measured level.
  // A pluck at the same frequency can still rise out of the noise.
  const noise=new Map<number,number>();
  for(const midi of new Set(calibration.flatMap(f=>f.tones.map(t=>t.midi)))) {
    const ambient=median(calibration.map(f=>f.tones.find(t=>t.midi===midi)?.amp??0));
    if(ambient) noise.set(midi,ambient);
  }
  const filtered=play.map(f=>({...f,tones:f.tones.filter(t=>t.amp>2.2*(noise.get(t.midi)??0))}));
  const typical=reference?Math.min(peak,Math.max(peak*.35,reference)):peak;
  const floor = Math.max(.00012, room * 1.45, typical * .018);
  const attacks = findAttacks(filtered, floor).map(a => ({ ...a, time: a.time - origin }));
  const strong = attacks.filter(a => a.relative >= .6 && a.length >= .047);
  const onsets = new Set(expected.map(n => n.at)).size;
  if (!strong.length || strong.length < onsets * .32 || strong.length > expected.length * 3 + 6) {
    return unclear('Couldn’t hear a clear line. Move closer or lower the click.');
  }
  // Two frets an octave apart can have indistinguishable spectral
  // evidence. Never guess that a harmonic was a separate pluck.
  if (expected.some((n,i) => expected.slice(i+1,i+6).some(other =>
    n.at === other.at && (n.midi - other.midi) % 12 === 0))) {
    return unclear('I can’t separate doubled pitches. Try Melody only or mark this rep yourself.');
  }
  return matchPlaying(plan, attacks);
}

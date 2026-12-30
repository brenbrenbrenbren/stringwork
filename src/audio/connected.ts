import type { Articulation, NoteEvent } from '../core/types';
import { guitarAsset, guitarSample, sampleBytes, tuningCents } from './samples';

/** A single physical string in the current pass. Times are in seconds. */
export interface Stroke {
  start: number;
  string: number;
  asset: string;
  how?: Articulation;
  velocity: number;
  gain: number;
  hold: number;
  release: number;
  slide?: number; // frets travelled at the end of this note
}

function canJoin(from: number, to: number, how?: Articulation): boolean {
  return how === 'slide' ? from !== to : how === 'hammer' ? from < to : how === 'pull' && from > to;
}

/** Resolve transitions after transposition, Melody only and loop selection. No
 * previous note outside the loop can supply an attack or pull a string off. */
export function connectedStrokes(notes: NoteEvent[], loop: [number, number], tempo: number): Stroke[] {
  const beat = 60 / tempo;
  const length = (loop[1] - loop[0]) * beat;
  const events = notes.filter(n => n.at >= loop[0] - 1e-6 && n.at < loop[1] - 1e-6)
    .sort((a, b) => a.at - b.at);
  // Imported parts may contain several events on the same beat. Treat their
  // strings as one attack and let a moving voice leave the other strings alone.
  const groups: NoteEvent[][] = [];
  for (const n of events) {
    const last = groups.at(-1);
    if (last && last[0].at === n.at) last.push(n);
    else groups.push([n]);
  }
  const attacks = groups.map((group, i) => {
    const at = group[0].at;
    const before = i ? at - groups[i-1][0].at : Infinity;
    const after = (groups[i+1]?.[0].at ?? loop[1]) - at;
    const spacing = Math.min(before, after) * beat;
    // Small, repeatable push and pull for lines with no hand-placed timing.
    const natural = at % 1 ? 7 : i && group[0].d > 1 ? 10 : 0;
    const lag = (group[0].offsetMs ?? natural) / 1000;
    const limit = Math.min(.06, spacing * .22);
    const time = Math.max(0, (at - loop[0]) * beat + Math.max(-limit, Math.min(limit, lag)));
    const count = group.reduce((sum, n) => sum + n.spots.length, 0);
    return { time, count, roll: Math.min(.008, spacing * .16 / count) };
  });

  const result: Stroke[] = [];
  const lastOnString = new Map<number, { stroke: Stroke; fret: number; end: number; trim: number }>();
  groups.forEach((group, i) => {
    const { time, count, roll } = attacks[i];
    const next = attacks[i+1];
    const level = count > 2 ? .78 : count === 2 ? .90 : 1;
    let index = 0;
    for (const note of group) for (const spot of note.spots) {
      const prev = lastOnString.get(spot.s);
      const linked = prev && prev.end >= note.at - 1e-6 && canJoin(prev.fret, spot.f, note.how);
      const how = linked ? note.how : undefined;
      const start = Math.max(0, time + roll * index++ - (how ? .002 : 0));
      const vel = note.vel ?? (note.at % 1 ? .665 : .735);
      const asset = guitarAsset(how ? 'fingerstyle' : 'picked', spot, vel, 0);
      const trim = (note.releaseOffsetMs ?? 0) / 1000;
      const writtenEnd = time + note.d * beat;
      let end = writtenEnd;
      if (note.ring) end += 1.4 * beat;
      else if (next) end = Math.min(end + .080, next.time + .046);
      const stroke: Stroke = {
        start, string: spot.s, asset, how, velocity: vel, gain: level * (spot.s < 2 ? .85 : 1),
        hold: Math.max(.012, Math.min(length, end + trim) - start),
        release: next ? .24 : .34,
      };
      if (prev) {
        // A string cannot sustain two frets. Damp just this string on a new
        // pick, or carry the previous vibration right into a slurred note.
        const p = prev.stroke;
        const gap = start - p.start;
        if (how || gap <= p.hold + .06) {
          const handoff = gap + (how ? .007 : -.012) + Math.min(0, prev.trim);
          p.hold = Math.max(.008, Math.min(p.hold, handoff));
          p.release = how ? .055 : .088;
          if (how === 'slide') p.slide = spot.f - prev.fret;
        }
      }
      result.push(stroke);
      lastOnString.set(spot.s, { stroke, fret: spot.f, end: note.at + note.d, trim });
    }
  });
  return result;
}

/** A single shared stereo path per context. This short licensed impulse is the
 * room around the guitar. It contains neither played notes nor a phrase. */
export async function connectedRoom(c: AudioContext, output: AudioNode): Promise<AudioNode> {
  const ir = await c.decodeAudioData(await sampleBytes('audio/connected-room.wav'));
  const input = new BiquadFilterNode(c, { type: 'highpass', frequency: 100, Q: -3.01 });
  const tone = new BiquadFilterNode(c, { type: 'lowpass', frequency: 9800, Q: -3.01 });
  input.connect(tone);
  const mono = new GainNode(c, { channelCount: 1, channelCountMode: 'explicit' });
  tone.connect(mono);
  tone.connect(new GainNode(c, { gain: .92 })).connect(output);
  mono.connect(new GainNode(c, { gain: .08 })).connect(output);
  // The impulse was calibrated at 44.1 kHz. decodeAudioData resamples it to
  // the device rate. Compensate for the resulting change in number of taps.
  const room = c.createConvolver();
  room.normalize = false;
  room.buffer = ir;
  mono.connect(room).connect(new GainNode(c, { gain: .020978 * 44100 / c.sampleRate })).connect(output);
  return input;
}

const levels = new WeakMap<AudioBuffer, Map<number, number>>();

// Match the audition's mid-channel level over the first 158 ms of the part
// actually played. A pull-off starts later in the softer finger recording.
function levelAt(buffer: AudioBuffer, offset: number) {
  let cache = levels.get(buffer);
  if (!cache) { cache = new Map(); levels.set(buffer, cache); }
  const cached = cache.get(offset);
  if (cached !== undefined) return cached;
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const from = Math.round(offset * buffer.sampleRate);
  const to = Math.min(left.length, from + Math.round(.158 * buffer.sampleRate));
  let power = 0;
  for (let i = from; i < to; i++) power += ((left[i] + right[i]) * .5) ** 2;
  const rms = Math.max(.012, Math.sqrt(power / Math.max(1, to - from)));
  cache.set(offset, rms);
  return rms;
}

export function playStroke(c: AudioContext, output: AudioNode, stroke: Stroke, when: number) {
  const { asset, how, hold, release, slide } = stroke;
  const buffer = guitarSample(asset);
  const cents = tuningCents(asset);
  const src = new AudioBufferSourceNode(c, { buffer, detune: cents });
  // Bank files retain up to 3 ms before the pick. Skip the pick transient
  // only on the arriving note of a legato gesture.
  const offset = how === 'slide' ? .076 : how ? .032 : 0;
  const attack = how === 'slide' ? .018 : how ? .008 : .002;
  const db = -22 + (Math.min(.91, stroke.velocity) - .70) * 26 + (how === 'slide' ? -.2 : how ? .5 : 0);
  // Match the loudness of the reference after the browser's output limiter.
  const level = .97 * stroke.gain * 10 ** (db / 20) / levelAt(buffer, offset);
  const gain = new GainNode(c, { gain: 0 });
  const filter = new BiquadFilterNode(c, { type: 'lowpass', frequency: how ? 4600 : 14500, Q: -3.01 });
  src.connect(filter).connect(gain).connect(output);
  gain.gain.setValueAtTime(0, when);
  gain.gain.linearRampToValueAtTime(level, when + Math.min(attack, hold * .7));
  gain.gain.setValueAtTime(level, when + hold);
  gain.gain.setTargetAtTime(0, when + hold, release / 6);
  if (slide) {
    const travel = Math.min(.061, hold * .68);
    const from = when + hold - travel - Math.min(.007, hold * .1);
    // Glide only this string. Neighbouring voices keep their original pitch.
    const curve = Float32Array.from({ length: 26 }, (_, i) => {
      const t = i / 25;
      return cents + slide * 100 * t * t * (3 - 2 * t);
    });
    src.detune.setValueCurveAtTime(curve, from, travel);
  }
  const endTime = when + hold + release + .012;
  src.start(when, offset);
  src.stop(endTime);
  return { src, gain, endTime, stringIdx: stroke.string };
}

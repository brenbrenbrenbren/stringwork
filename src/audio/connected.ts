import type { Articulation, NoteEvent } from '../core/types';
import { guitarAsset, guitarSample, sampleBytes, tuningCents, type SampledGuitar } from './samples';

interface Change {
  how: Articulation;
  frets: number; // absolute displacement from the recorded fret, never from the last move
  at: number; // seconds into the stroke
  velocity: number;
  gain: number;
}

/** One recording, from a pick until this string is released or picked again. */
export interface Stroke {
  start: number;
  string: number;
  fret?: number;
  asset: string;
  velocity: number;
  gain: number;
  hold: number;
  release: number;
  entry?: { frets: number; offset: number };
  moves?: Change[];
}

export const STRING_RELEASE = .27;

function canJoin(from: number, to: number, how?: Articulation): how is Articulation {
  return how === 'slide' ? from !== to : how === 'hammer' ? from < to : how === 'pull' && from > to;
}

/** Plan the whole string before scheduling the attack. The clock, the tab and
 * the underlying notes stay independent of the number of picked attacks. */
export function connectedStrokes(notes: NoteEvent[], loop: [number, number], tempo: number,
                                 voice: 'connected' | SampledGuitar = 'connected'): Stroke[] {
  const beat = 60 / tempo;
  const length = (loop[1] - loop[0]) * beat;
  const expressive = voice === 'connected';
  const bank = expressive ? 'picked' : voice;
  const events = notes.filter(n => n.at < loop[1] - 1e-6).sort((a, b) => a.at - b.at);
  const lastOnString = new Map<number, {
    fret: number; end: number; root: number; asset: string; onset: number; stroke?: Stroke;
  }>();
  const takes = new Map<string, number>();
  const groups: NoteEvent[][] = [];
  for (const n of events) {
    if (n.at < loop[0] - 1e-6) {
      // Remember the vibration, never schedule audio before the loop. A slur
      // on the downbeat can enter the sustain of the original recording.
      for (const spot of n.spots) {
        const prev = lastOnString.get(spot.s);
        const linked = prev && prev.end >= n.at - 1e-6 && canJoin(prev.fret, spot.f, n.how);
        lastOnString.set(spot.s, {
          fret: spot.f, end: n.at + n.d, root: linked ? prev.root : spot.f,
          asset: linked ? prev.asset : guitarAsset(bank, spot, n.vel ?? .74, 0),
          onset: linked ? prev.onset : (n.at - loop[0]) * beat + (expressive ? (n.offsetMs ?? 0) / 1000 : 0),
        });
      }
      continue;
    }
    const last = groups.at(-1);
    if (last && last[0].at === n.at) last.push(n);
    else groups.push([n]);
  }
  const attacks = groups.map((group, i) => {
    const at = group[0].at;
    const before = i ? at - groups[i-1][0].at : Infinity;
    const after = (groups[i+1]?.[0].at ?? loop[1]) - at;
    const spacing = Math.min(before, after) * beat;
    const natural = at % 1 ? 7 : i && group[0].d > 1 ? 10 : 0;
    const lag = expressive ? (group[0].offsetMs ?? natural) / 1000 : 0;
    const limit = Math.min(.06, spacing * .22);
    const time = Math.max(0, (at - loop[0]) * beat + Math.max(-limit, Math.min(limit, lag)));
    const count = group.reduce((sum, n) => sum + n.spots.length, 0);
    return { time, count, roll: Math.min(.008, spacing * .16 / count), lead: Math.min(.002, spacing * .1) };
  });

  const result: Stroke[] = [];
  groups.forEach((group, i) => {
    const { time, count, roll, lead } = attacks[i];
    const next = attacks[i+1];
    const level = expressive ? (count > 2 ? .78 : count === 2 ? .90 : 1)
      : 1 / (count > 2 ? 1.18 : count === 2 ? 1.08 : 1);
    let index = 0;
    for (const note of group) for (const spot of note.spots) {
      const prev = lastOnString.get(spot.s);
      const link = prev && (prev.stroke || Math.abs(note.at - loop[0]) < 1e-6)
        && prev.end >= note.at - 1e-6 && canJoin(prev.fret, spot.f, note.how) ? prev : undefined;
      const start = Math.max(0, time + roll * index++ - (expressive && link ? lead : 0));
      const velocity = note.vel ?? (expressive && note.at % 1 ? .665 : .735);
      const gain = level * (spot.s < 2 ? .85 : 1);
      const writtenEnd = time + note.d * beat;
      let end = writtenEnd;
      if (note.ring) end += 1.4 * beat;
      else if (expressive && next) end += Math.min(.080, Math.max(0, next.time + .046 - end));
      else if (!expressive) end += (bank === 'fingerstyle' ? .15 : -Math.min(.06, note.d / 8)) * beat;
      if (expressive) end += (note.releaseOffsetMs ?? 0) / 1000;
      end = Math.max(start + .012, Math.min(length, end));

      let stroke = link?.stroke;
      if (link && stroke) {
        (stroke.moves ??= []).push({ at: start - stroke.start, how: note.how!,
          frets: spot.f - link.root, velocity, gain });
      } else {
        const previous = prev?.stroke;
        if (previous && previous.start + previous.hold >= start - .06) {
          previous.hold = Math.max(.008, Math.min(previous.hold, start - previous.start));
          previous.release = STRING_RELEASE;
        }
        const key = spot.s + '-' + spot.f;
        const take = takes.get(key) ?? 0;
        if (!link) takes.set(key, take + 1);
        stroke = {
          start, string: spot.s, fret: link?.root ?? spot.f, asset: link?.asset ?? guitarAsset(bank, spot, velocity, take),
          velocity, gain, hold: 0, release: 0,
        };
        if (link) stroke.entry = { frets: spot.f - link.root, offset: Math.max(.09, start - link.onset) };
        result.push(stroke);
      }
      stroke.hold = end - stroke.start;
      stroke.release = expressive ? (next ? .24 : .34) : bank === 'fingerstyle' ? .55 : .36;
      lastOnString.set(spot.s, { stroke, fret: spot.f, root: link?.root ?? spot.f,
        asset: stroke.asset, onset: link?.onset ?? start, end: note.at + note.d });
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

// Normalize from the sounding portion of the take. Quantize the cache key so
// tempo ramps don't collect a separate reading for every millisecond.
function levelAt(buffer: AudioBuffer, offset: number) {
  let cache = levels.get(buffer);
  if (!cache) { cache = new Map(); levels.set(buffer, cache); }
  const key = Math.round(offset * 100);
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const from = Math.round(key / 100 * buffer.sampleRate);
  const to = Math.min(left.length, from + Math.round(.158 * buffer.sampleRate));
  let power = 0;
  for (let i = from; i < to; i++) power += ((left[i] + right[i]) * .5) ** 2;
  const rms = Math.max(.012, Math.sqrt(power / Math.max(1, to - from)));
  cache.set(key, rms);
  return rms;
}

const sustains = new WeakMap<AudioBuffer, { buffer: AudioBuffer; loopStart: number; loopEnd: number }>();

// At practice speeds a chain can outlast its recorded string. Find matching
// phases well after the pick and blend through the seam on both channels.
// The original take stays untouched for ordinary notes and other voices.
function sustain(c: AudioContext, original: AudioBuffer) {
  const cached = sustains.get(original);
  if (cached) return cached;
  const sr = original.sampleRate;
  const end = Math.min(Math.floor(.82 * sr), Math.floor(original.length * .8));
  const blend = Math.floor(end * .13);
  const base = Math.floor(end * .54);
  const signal = original.getChannelData(0);
  let best = -Infinity;
  let start = base;
  for (let k = base; k < base + Math.ceil(.014 * sr); k++) {
    let dot = 0, power = 0;
    for (let j = 1; j <= blend; j += 12) {
      const x = signal[k - j];
      dot += x * signal[end - j];
      power += x * x;
    }
    const score = dot / Math.sqrt(power + 1e-10);
    if (score > best) { best = score; start = k; }
  }
  const buffer = c.createBuffer(original.numberOfChannels, end, sr);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    data.set(original.getChannelData(ch).subarray(0, end));
    for (let j = 1; j <= blend; j++) {
      const w = .5 + .5 * Math.cos(Math.PI * j / blend);
      data[end - j] += w * (data[start - j] - data[end - j]);
    }
  }
  const result = { buffer, loopStart: start / sr, loopEnd: end / sr };
  sustains.set(original, result);
  return result;
}

export function playStroke(c: AudioContext, output: AudioNode, stroke: Stroke, when: number,
                           dry?: { voice: SampledGuitar; send: AudioNode }) {
  const { asset, hold, release, entry, moves = [] } = stroke;
  const buffer = guitarSample(asset);
  const cents = tuningCents(asset);
  const offset = Math.min(entry?.offset ?? 0, .50, buffer.duration * .34);
  const initial = cents + 100 * (entry?.frets ?? 0);
  // Only extend the sustain if a *transition* would fall in the dying tail.
  let age = offset, last = 0, pitch = initial;
  const path = moves.map(move => {
    const gap = move.at - last;
    const travel = Math.min(gap * .65, move.how === 'slide' ? .061 : move.how === 'hammer' ? .004 : .006);
    const from = pitch;
    pitch = cents + 100 * move.frets;
    age += gap * 2 ** (from / 1200);
    last = move.at;
    return { move, from, to: pitch, travel, age };
  });
  const extend = moves.length > 0 && age + .16 >= Math.min(.82, buffer.duration * .8);
  const source = extend ? { ...sustain(c, buffer), loop: true } : { buffer };
  const src = new AudioBufferSourceNode(c, { ...source, detune: initial });
  const gain = new GainNode(c, { gain: 0 });
  const cutoff = dry ? dry.voice === 'fingerstyle' ? 12500 : dry.voice === 'electric'
    ? 4100 + 1500 * stroke.velocity : 8300 : 14500;
  const filter = new BiquadFilterNode(c, { type: 'lowpass', frequency: entry ? 4600 : cutoff, Q: dry ? .55 : -3.01 });
  src.connect(filter);
  if (dry) {
    filter.connect(new StereoPannerNode(c, { pan: -.18 + stroke.string / 5 * .36 })).connect(gain);
    gain.connect(dry.send);
  } else filter.connect(gain);
  gain.connect(output);

  function level(note: Pick<Stroke, 'gain' | 'velocity'>, elapsed: number) {
    // The fretting hand puts some energy back into the vibrating string.
    // Recover natural decay gradually, without amplifying the noise floor.
    const reference = levelAt(buffer, 0);
    const rms = Math.max(reference / 4, levelAt(buffer, Math.min(.55, elapsed)));
    if (dry) return note.gain * note.velocity * reference / rms;
    const db = -22 + (Math.min(.91, note.velocity) - .70) * 26;
    return .97 * note.gain * 10 ** (db / 20) / rms;
  }

  let volume = level(stroke, offset);
  let settled = when + Math.min(entry ? .014 : .002, (moves[0]?.at ?? hold) * .2);
  gain.gain.setValueAtTime(0, when);
  gain.gain.linearRampToValueAtTime(volume, settled);
  const fadeTo = (time: number) => {
    if (extend) volume *= Math.exp(-.85 * (time - settled));
    gain.gain.exponentialRampToValueAtTime(volume, time);
  };
  for (let i = 0; i < path.length; i++) {
    const { move, from, to, travel, age } = path[i];
    const arrive = when + move.at;
    const begin = arrive - travel;
    // A fret change snaps to pitch in a few ms. Only a slide traverses
    // intermediate pitches long enough to hear them as a glide.
    const curve = Float32Array.from({ length: 26 }, (_, j) => {
      const t = j / 25;
      return from + (to - from) * t * t * (3 - 2 * t);
    });
    src.detune.setValueCurveAtTime(curve, begin, travel);
    fadeTo(begin);
    const slide = move.how === 'slide';
    filter.frequency.setTargetAtTime(slide ? 4600 : 5200, begin, .008);
    volume = level(move, age) * (move.how === 'pull' ? .88 : slide ? .93 : 1);
    settled = arrive + Math.min(slide ? .014 : .008, ((moves[i+1]?.at ?? hold) - move.at) * .2);
    gain.gain.linearRampToValueAtTime(volume, settled);
  }
  fadeTo(when + hold);
  gain.gain.setTargetAtTime(0, when + hold, release / 5);
  const endTime = when + hold + release + .012;
  src.start(when, offset);
  src.stop(endTime);
  return { src, gain, endTime, stringIdx: stroke.string };
}

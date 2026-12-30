import FFT from 'fft.js';

// A short overlapping spectrum lets a ringing string coexist with a newly
// plucked one. No score or target pitch goes into this part of the detector.
interface Tone { midi: number; amp: number }
export interface Frame {
  time: number;
  level: number;
  click: number;
  flux: number;
  clipped: boolean;
  tones: Tone[];
}

const size = 2048;
const hop = .012;
const duration = .084;
const fft = new FFT(size);
const spectrum = new Float32Array(size * 2);
const input = new Float32Array(size);
const amplitude = new Float32Array(size / 2);

const semitones = (f: number) => 69 + 12 * Math.log2(f / 440);

export class GuitarMeter {
  private window: Float32Array;
  private step: number;
  private buffer = new Float32Array(0);
  private time = 0;
  private bins: number;
  private previous = new Float32Array(size / 2);

  constructor(rate: number) {
    this.bins = size / rate;
    this.step = Math.round(hop * rate);
    const n = Math.min(size, Math.round(duration * rate));
    this.window = Float32Array.from({ length: n }, (_, i) => (1 - Math.cos(2 * Math.PI * i / n)) / n);
  }

  // Only keep the overlap needed by the next window. Clock readings come
  // from the capture thread, independent of display and layout timing.
  push(chunk: Float32Array, start: number): Frame[] {
    const rate = size / this.bins;
    if (Math.abs(this.time + this.buffer.length / rate - start) > .004) this.buffer = new Float32Array(0);
    const samples = new Float32Array(this.buffer.length + chunk.length);
    samples.set(this.buffer);
    samples.set(chunk, this.buffer.length);
    const base = start - this.buffer.length / rate;
    const frames: Frame[] = [];
    let i = 0;
    for (; i + this.window.length <= samples.length; i += this.step) {
      frames.push(this.measure(samples, i, base + (i + this.window.length / 2) / rate));
    }
    this.buffer = samples.slice(i);
    this.time = base + i / rate;
    return frames;
  }

  private measure(samples: Float32Array, offset: number, time: number): Frame {
    let clipped = 0;
    const n = this.window.length;
    for (let i = 0; i < n; i++) {
      const x = samples[offset + i];
      if (Math.abs(x) >= .985) clipped++;
      input[i] = x * this.window[i];
    }
    input.fill(0, n);
    fft.realTransform(spectrum, input);
    const bin = this.bins;
    let power = 0, peak = 0, click = 0, rise = 0;
    for (let i = 1; i <= Math.min(size / 2 - 1, 2900 * bin); i++) {
      const sq = spectrum[i*2] ** 2 + spectrum[i*2+1] ** 2;
      const a = amplitude[i] = Math.sqrt(sq);
      const f = i / bin;
      if (f >= 70 && f <= 1850) {
        rise += Math.max(0, a - this.previous[i]) ** 2;
        this.previous[i] = a;
        power += sq;
        peak = Math.max(peak, a);
      }
      // Listen clicks sit above the entire scoring band.
      if (Math.abs(f - 2300) < 65 || Math.abs(f - 2750) < 65) click = Math.max(click, a);
    }
    const level = Math.sqrt(power * 4 * n / (3 * size));
    const frame: Frame = { time, level, click, flux: Math.sqrt(rise * 4 * n / (3 * size)), clipped: clipped > .01 * n, tones: [] };
    if (peak < .00007 || peak < level * .18) return frame;

    // Interpolate local maxima between FFT bins. A separate fundamental
    // needs its own peak. Don't count a strong overtone as another string.
    const peaks: { f: number; amp: number }[] = [];
    for (let i = Math.floor(78 * bin); i < 1820 * bin; i++) {
      const a = amplitude[i], l = amplitude[i-1], r = amplitude[i+1];
      if (a < peak * .065 || a <= l || a < r) continue;
      const f = (i + .5 * (l-r) / (l+r-2*a)) / bin;
      peaks.push({ f, amp: a });
    }
    const roots: { f: number; weight: number }[] = [];
    for (const p of peaks) {
      const midi = Math.round(semitones(p.f));
      if (midi < 39 || midi > 82) continue;
      let amp = p.amp;
      let weighted = p.f * p.amp;
      let support = 0;
      for (const q of peaks) {
        const h = Math.round(q.f / p.f);
        if (h >= 2 && h <= 7 && Math.abs(q.f - p.f*h) < Math.max(6, q.f * .023)) {
          support++;
          weighted += q.f / h * q.amp / Math.sqrt(h);
          amp += q.amp / Math.sqrt(h);
        }
      }
      if (amp < peak * .105) continue;
      const f = weighted / amp;
      const key = Math.round(semitones(f));
      if (key < 40 || key > 82) continue;
      if (roots.some(root => {
        const multiple = f / root.f;
        return multiple > 1.9 && Math.abs(multiple - Math.round(multiple)) < .018 * multiple &&
          root.weight > amp * (support ? 1.15 : .8);
      })) continue;
      // An acoustic body can give a loud short thump around 100–200 Hz.
      // Give more weight to bass peaks with corroborating upper partials.
      const weight = amp * Math.min(1, f / 260 + .18 * support);
      roots.push({ f, weight });
      frame.tones.push({ midi: key, amp: weight });
    }
    frame.tones.sort((a,b) => b.amp - a.amp);
    frame.tones = frame.tones.slice(0, 4).filter(t => t.amp >= frame.tones[0].amp * .115);
    return frame;
  }
}

export interface Attack { fresh: boolean; time: number; midi: number; strength: number; relative: number; length: number }

export function findAttacks(frames: Frame[], floor: number) {
  // Follow each pitch across frames, bridging brief dips. A new pitch may
  // begin without a volume spike (hammer, pull or slide). For repeated
  // pitches require a fresh rise in the energy of that string.
  const attacks: Attack[] = [];
  const tracks = new Map<number, { fresh: boolean; start: number; end: number; peak: number; count: number; relative: number; low: number }>();
  function finish(midi: number) {
    const t = tracks.get(midi)!;
    if (t.count >= 4 && t.peak > floor && (t.relative > .21 || (t.count >= 6 && t.relative > .145))) {
      attacks.push({ midi, fresh: t.fresh, time: t.start, strength: t.peak, relative: t.relative, length: t.end - t.start + hop });
    }
    tracks.delete(midi);
  }
  let lastRise = -Infinity;
  for (const [i,frame] of frames.entries()) {
    const now = frame.time;
    const previous = frames[i-3]?.level ?? floor;
    if (now - lastRise > .102 && frame.flux > Math.max(floor * .72, previous * .34)) lastRise = now;
    for (const [midi, t] of tracks) if (now - t.end > .045) finish(midi);
    if (frame.level < floor) continue;
    for (const { midi, amp } of frame.tones) {
      if (amp < floor * .5) continue;
      const relative = amp / frame.tones[0].amp;
      let t = tracks.get(midi);
      if (t && t.count >= 7 && now - t.start > .095 && ((amp > t.low * 1.4 && now - lastRise < .048) || (amp > t.low * 2.5 && amp > t.peak * .55))) {
        finish(midi);
        t = undefined;
      }
      if (!t) {
        const fresh = now - lastRise < (midi < 47 ? .21 : .105);
        t = { fresh, start: fresh ? lastRise : now, end: now, peak: 0, count: 0, relative: 0, low: Infinity };
        tracks.set(midi, t);
      }
      t.count++;
      t.end = now;
      t.relative = Math.max(t.relative, relative);
      if (t.count <= 6) t.low = amp;
      else t.low = Math.min(amp, t.low);
      t.peak = Math.max(t.peak, amp);
    }
  }
  for (const midi of tracks.keys()) finish(midi);
  return attacks.sort((a,b) => a.time - b.time);
}

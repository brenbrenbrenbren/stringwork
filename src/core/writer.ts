import { patternFor } from './patterns';
import {
  OPEN, noteName, parseNote,
  chordTones,
  guessKey,
  mod12,
  pitch,
  readChords,
  scaleFor,
  shortestShift,
  spanAt,
  spansOf,
  transposeChord,
  transposeKey,
  writeChords,
} from './theory';
import type { Bar, Chord, Key, Lick, LineStyle, NoteEvent, PracticeRoutine, Span, Spot, Wish } from './types';

export const ACOUSTIC_MAX_FRET = 12;
export const ELECTRIC_MAX_FRET = 17;

type Rng = () => number;
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: Rng, items: readonly T[]): T => items[Math.floor(r() * items.length)];

const RHYTHMS: Record<3 | 4, Record<1 | 2 | 3, number[][]>> = {
  4: {
    1: [[0, 2, 3], [0, 1.5, 3], [0, 2.5], [0, 1, 2.5]],
    2: [[0, 1, 1.5, 2.5, 3], [0, 1.5, 2, 3, 3.5], [0, 0.5, 1.5, 2, 3], [0, 1, 2, 2.5, 3]],
    3: [[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], [0, 0.5, 1, 1.5, 2, 3, 3.5], [0, 0.5, 1, 2, 2.5, 3, 3.5]],
  },
  3: {
    1: [[0, 2], [0, 1.5], [0, 1]],
    2: [[0, 1, 1.5, 2], [0, 0.5, 1, 2], [0, 1.5, 2, 2.5]],
    3: [[0, 0.5, 1, 1.5, 2, 2.5], [0, 0.5, 1, 1.5, 2]],
  },
};

const ENDINGS: Record<3 | 4, Record<1 | 2 | 3, number[][]>> = {
  4: { 1: [[0], [0, 2]], 2: [[0, 1, 2], [0, 0.5, 1, 2]], 3: [[0, 0.5, 1, 1.5, 2]] },
  3: { 1: [[0], [0, 1]], 2: [[0, 0.5, 1], [0, 1]], 3: [[0, 0.5, 1, 1.5]] },
};

const CONTOURS: ((x: number) => number)[] = [
  (x) => 0.8 - 1.6 * x,
  (x) => 1.6 * x - 0.8,
  (x) => Math.sin(Math.PI * x) * 1.4 - 0.4,
  (x) => 0.6 - Math.sin(Math.PI * x) * 1.3,
];

const MIX_ARCS: LineStyle[][] = [
  ['sixths', 'sixths', 'melody', 'steel'],
  ['thirds', 'melody', 'thirds', 'open'],
  ['open', 'sixths', 'melody', 'steel'],
  ['melody', 'thirds', 'sixths', 'open'],
];

const SIXTH_STRINGS: [number, number][] = [[3, 5], [2, 4], [1, 3]];
const THIRD_STRINGS: [number, number][] = [[4, 5], [3, 4], [2, 3]];
const REGISTER_CENTER = { low: 57, middle: 64, high: 69 };

function stepScale(midi: number, steps: number, scale: number[]): number {
  let rem = Math.abs(steps);
  let cur = midi;
  const dir = Math.sign(steps) || 1;
  while (rem > 0) {
    cur += dir;
    if (scale.includes(mod12(cur))) rem--;
  }
  return cur;
}

interface Shape {
  spots: Spot[];
  obliqueUp?: number; // acoustic pedal-steel hammer-in interval
  near?: boolean;
  fixed?: NoteEvent;
}

interface Onset {
  at: number;
  d: number;
  bar: number;
  style: LineStyle;
  want: number;
  strong: number;
  last: boolean;
  acoustic: boolean;
  span: Span;
  next?: Span;
  shapes: Shape[];
  r: Rng;
}

const spotFor = (s: number, midi: number): Spot => ({ s, f: midi - OPEN[s] });

function pairShapes(kind: 'sixths' | 'thirds', scale: number[], maxFret: number): Shape[] {
  const out: Shape[] = [];
  const pairs = kind === 'sixths' ? SIXTH_STRINGS : THIRD_STRINGS;
  const intervalSteps = kind === 'sixths' ? 5 : 2;
  for (const [lowS, highS] of pairs) {
    for (let f = 0; f <= maxFret; f++) {
      const p = OPEN[lowS] + f;
      if (!scale.includes(mod12(p))) continue;
      const hi = spotFor(highS, stepScale(p, intervalSteps, scale));
      const span = f === 0 || hi.f === 0 ? 0 : Math.abs(hi.f - f);
      if (hi.f >= 0 && hi.f <= maxFret && span <= 3) {
        out.push({ spots: [{ s: lowS, f }, hi] });
      }
    }
  }
  return out;
}

function singleShapes(scale: number[], maxFret: number, minString = 1): Shape[] {
  const out: Shape[] = [];
  for (let s = minString; s < 6; s++) {
    for (let f = 0; f <= maxFret; f++) {
      if (scale.includes(mod12(OPEN[s] + f))) out.push({ spots: [{ s, f }] });
    }
  }
  return out;
}

function steelShapes(scale: number[], tones: number[], maxFret: number): Shape[] {
  const out: Shape[] = [];
  for (const [lowS, tops] of [[3, [4, 5]], [4, [5]]] as const) {
    for (let f = 0; f <= maxFret - 2; f++) {
      const p = OPEN[lowS] + f;
      const up = stepScale(p, 1, scale);
      const diff = up - p;
      if (diff < 1 || diff > 2 || !scale.includes(mod12(p)) || !tones.slice(0, 3).includes(mod12(up))) continue;
      for (const topS of tops) {
        for (let g = Math.max(0, f - 1); g <= Math.min(maxFret, f + 3); g++) {
          const q = OPEN[topS] + g;
          if (tones.slice(0, 3).includes(mod12(q)) && mod12(q - up) !== 0) {
            out.push({ spots: [{ s: lowS, f }, { s: topS, f: g }], obliqueUp: diff });
          }
        }
      }
    }
  }
  return out;
}

const topPitch = (x: Shape) => Math.max(...x.spots.map((p, i) => pitch(p) + (i === 0 ? x.obliqueUp ?? 0 : 0)));
const handCenter = (x: Shape) => {
  const fretted = x.spots.filter((p) => p.f > 0);
  if (!fretted.length) return 1;
  return fretted.reduce((s, p) => s + p.f, 0) / fretted.length;
};
const sameStrings = (a: Shape, b: Shape) =>
  a.spots.length === b.spots.length && a.spots.every((p, i) => p.s === b.spots[i].s);

function candidatesFor(o: Onset, key: Key): Shape[] {
  const maxFret = o.acoustic ? ACOUSTIC_MAX_FRET : ELECTRIC_MAX_FRET;
  const scale = scaleFor(o.span.chord, key);
  const tones = chordTones(o.span.chord);
  let base: Shape[];
  if (o.style === 'sixths') base = pairShapes('sixths', scale, maxFret);
  else if (o.style === 'thirds') base = pairShapes('thirds', scale, maxFret);
  else if (o.style === 'fiddle') base = singleShapes(scale, maxFret, 2);
  else base = singleShapes(scale, maxFret, 1);

  if (o.style === 'steel' && o.d >= 1) {
    base.push(...steelShapes(scale, tones, maxFret));
    base.push(...pairShapes('thirds', scale, maxFret));
  }
  if (o.d <= 0.5 && !o.strong && o.style !== 'fiddle') {
    const nextScale = scaleFor((o.next ?? o.span).chord, key);
    const kin =
      o.style === 'sixths'
        ? pairShapes('sixths', nextScale, maxFret)
        : o.style === 'thirds'
          ? pairShapes('thirds', nextScale, maxFret)
          : singleShapes(nextScale, maxFret);
    for (const x of kin) {
      if (x.spots.every((p) => p.f > 1)) {
        base.push({ spots: x.spots.map((p) => ({ s: p.s, f: p.f - 1 })), near: true });
      }
    }
  }
  return base.filter((x) => x.spots.every((p, i) => p.f >= 0 && p.f + (i === 0 ? x.obliqueUp ?? 0 : 0) <= maxFret));
}

function shapeCost(x: Shape, o: Onset, tones: number[]): number {
  if (x.fixed) return 0;
  const pcs = x.spots.map((p, i) => mod12(pitch(p) + (i === 0 ? x.obliqueUp ?? 0 : 0)));
  const nonChord = pcs.filter((pc) => !tones.includes(pc)).length;
  let c = x.near ? 0.9 : nonChord * (o.strong * 3.4 + (o.d >= 1 ? 1.4 : 0.2));
  if (pcs.length === 1 && !x.near) {
    const idx = tones.indexOf(pcs[0]);
    // Reward singing 3rds & 7ths on chord changes
    if (o.strong) c += idx === 1 ? -0.9 : idx === 3 ? -0.6 : idx === 0 && !o.last ? 0.4 : 0;
  }
  if (pcs.length === 2 && o.strong && !nonChord && !pcs.includes(tones[1])) c += 0.6;
  if (o.last && !x.near) c += pcs.includes(tones[1]) || pcs.includes(tones[0]) ? -0.3 : 2.2;
  if (o.style === 'steel' && o.d >= 1) c += x.obliqueUp ? -2.4 : 0.4;
  // Mild preference for open strings when clean on acoustic
  if (o.acoustic && x.spots.some((p) => p.f === 0)) c -= 0.22;
  const maxF = Math.max(...x.spots.map((p) => p.f));
  c += Math.max(0, maxF - (o.acoustic ? 9 : 14)) * 0.45 + Math.abs(topPitch(x) - o.want) * 0.28;
  return c + o.r() * 0.85;
}

function transitionCost(a: Shape, b: Shape, dt: number): number {
  const interval = topPitch(b) - topPitch(a);
  const handJump = Math.abs(handCenter(b) - handCenter(a));
  if (a.near) {
    if (!sameStrings(a, b) || b.obliqueUp || b.spots.some((p, i) => p.f - a.spots[i].f !== 1)) return 1e6;
    return -0.7;
  }
  let c = interval === 0 ? 1.4 : [0, 0, 0, 0.25, 0.45, 0.65, 1.2, 1.1, 1.8, 2.0, 2.2, 2.5, 2.2][Math.min(12, Math.abs(interval))];
  c += (Math.max(0, handJump - 2) * 0.48) / Math.max(0.5, dt);
  if (a.spots.length === 1 && b.spots.length === 1) {
    c += Math.max(0, Math.abs(a.spots[0].s - b.spots[0].s) - 1) * 1.1;
  }
  return c;
}

function solveVoiceLeading(onsets: Onset[], key: Key): Shape[] {
  const layers: { x: Shape; c: number; prev: number }[][] = [];
  onsets.forEach((o, i) => {
    const tones = chordTones(o.span.chord);
    const prevLayer = i > 0 ? layers[i - 1] : null;
    const dt = i > 0 ? o.at - onsets[i - 1].at : 0;
    const pool = o.shapes.length ? o.shapes : candidatesFor(o, key);
    let layer = pool.map((x) => {
      const own = shapeCost(x, o, tones);
      if (!prevLayer) return { x, c: own + (x.near && onsets.length === 1 ? 1e6 : 0), prev: -1 };
      let bestC = Infinity;
      let bestJ = 0;
      const afterRest = dt > onsets[i - 1].d + 0.9;
      prevLayer.forEach((p, j) => {
        const stepC = afterRest && !p.x.near ? transitionCost(p.x, x, 4) * 0.35 : transitionCost(p.x, x, dt);
        if (p.c + stepC < bestC) {
          bestC = p.c + stepC;
          bestJ = j;
        }
      });
      return { x, c: bestC + own, prev: bestJ };
    });
    const isEnd = i === onsets.length - 1 || onsets[i + 1].at > o.at + o.d + 0.01;
    if (isEnd) layer = layer.filter((s) => !s.x.near);
    layers.push(layer.sort((a, b) => a.c - b.c).slice(0, 80));
  });

  const out: Shape[] = [];
  let k = 0;
  for (let i = onsets.length - 1; i >= 0; i--) {
    out.unshift(layers[i][k].x);
    k = layers[i][k].prev;
  }
  return out;
}

function positionLadder(pcs: number[], baseFret: number, maxFret: number): Spot[] {
  const out: Spot[] = [];
  for (let s = 0; s < 6; s++) {
    for (let f = baseFret; f <= Math.min(maxFret, baseFret + 4); f++) {
      const p = OPEN[s] + f;
      if (pcs.includes(mod12(p)) && (!out.length || p > pitch(out[out.length - 1]))) {
        out.push({ s, f });
      }
    }
  }
  return out;
}

function openVoicingBar(barIndex: number, allSpans: Span[], beats: 3 | 4, wish: Wish, key: Key, r: Rng): NoteEvent[] {
  const out: NoteEvent[] = [];
  const patterns: Record<1 | 2 | 3, [number, number][][]> = {
    1: [[[0, 0], [1, 1], [2, 2]], [[0, 0], [0, 2], [2, 3]]],
    2: [[[0, 0], [0.5, 1], [1, 2], [1.5, 3], [2.5, 2], [3, 3]], [[0, 0], [1, 2], [1.5, 1], [2, 3], [3, 2]]],
    3: [[[0, 0], [0.5, 1], [1, 2], [1.5, 3], [2, 1], [2.5, 2], [3, 3], [3.5, 2]]],
  };
  const pat = pick(r, patterns[wish.busy]);
  const maxFret = wish.acoustic ? ACOUSTIC_MAX_FRET : ELECTRIC_MAX_FRET;
  const near = wish.where === 'low' ? 2 : wish.where === 'middle' ? 5 : 7;

  for (const s of allSpans.filter((q) => q.at >= barIndex * beats && q.at < (barIndex + 1) * beats)) {
    const tones = chordTones(s.chord);
    const scale = scaleFor(s.chord, key);
    const bassPc = s.chord.bass ?? s.chord.root;
    const candidates: Spot[][] = [];
    for (const bs of [0, 1, 2]) {
      for (let f = 0; f <= Math.min(9, maxFret); f++) {
        if (mod12(OPEN[bs] + f) !== bassPc) continue;
        const pickVoice = (str: number, ok: number[]) => {
          for (let g = Math.max(0, f - 2); g <= Math.min(maxFret, f + 3); g++) {
            if (ok.includes(mod12(OPEN[str] + g))) return { s: str, f: g };
          }
          return null;
        };
        const v1 = pickVoice(Math.min(5, bs + 2), [tones[2], tones[0]]);
        const v2 = pickVoice(Math.min(5, bs + 3), [tones[1]]);
        const nine = mod12(s.chord.root + 2);
        const v3 = pickVoice(Math.min(5, bs + 4), [tones[3] ?? nine, scale.includes(nine) ? nine : tones[2], tones[0]]);
        if (v1 && v2 && v3 && new Set([bs, v1.s, v2.s, v3.s]).size >= 3) {
          candidates.push([{ s: bs, f }, v1, v2, v3]);
        }
      }
    }
    const chosen =
      candidates.sort((a, b) => Math.abs(a[0].f - near) - Math.abs(b[0].f - near))[0] ??
      positionLadder(tones, Math.max(0, near - 2), maxFret).slice(0, 4);
    if (!chosen.length) continue;
    for (const [offset, idx] of pat) {
      if (offset >= s.d) continue;
      const spot = chosen[Math.min(idx, chosen.length - 1)];
      const existing = out.find((n) => Math.abs(n.at - (s.at + offset)) < 1e-4);
      if (existing) existing.spots.push(spot);
      else out.push({ at: s.at + offset, d: s.d - offset, spots: [spot], ring: true, vel: offset === 0 ? 0.72 : 0.66 });
    }
  }
  return out;
}

function fingerBar(
  kind: 'arpeggio' | 'scale' | 'skip' | 'approach' | 'chromatic',
  barIndex: number,
  allSpans: Span[],
  beats: 3 | 4,
  key: Key,
  wish: Wish,
  walk: { p: number; dir: number },
  r: Rng,
): NoteEvent[] {
  const unit = kind === 'chromatic' ? 0.5 : ([1, 0.5, 0.5][wish.busy - 1]);
  const maxFret = wish.acoustic ? ACOUSTIC_MAX_FRET : ELECTRIC_MAX_FRET;
  const baseFret = wish.where === 'low' ? 1 : wish.where === 'middle' ? 4 : 7;
  const from = barIndex * beats;
  const out: NoteEvent[] = [];
  const patterns: Record<string, number[][]> = {
    arpeggio: [[1], [2, -1], [1, 1, -1]],
    scale: [[1], [1, 1, -1, 1], [2, -1]],
    skip: [[2, -1], [3, -2]],
    approach: [[1]],
    chromatic: [[1]],
  };
  const pat = pick(r, patterns[kind]);
  let k = 0;
  let lastChord: Chord | null = null;

  const nearestSpot = (list: Spot[], targetPitch: number) =>
    list.reduce((a, b) => (Math.abs(pitch(b) - targetPitch) < Math.abs(pitch(a) - targetPitch) ? b : a));

  for (let i = 0; i * unit < beats - 1e-6; i++) {
    const at = from + i * unit;
    const chord = spanAt(allSpans, at).chord;
    const chordLadder = positionLadder(chordTones(chord).slice(0, 4), baseFret, maxFret);
    const scaleLadder = positionLadder(scaleFor(chord, key), baseFret, maxFret);
    const pool = kind === 'scale' ? scaleLadder : chordLadder;
    if (!pool.length) continue;

    let spot: Spot;
    if (kind === 'chromatic' && i >= Math.floor(beats / unit) - 3) {
      // Smooth 3-note chromatic approach directly into the next bar's chord 3rd!
      const nextChord = spanAt(allSpans, from + beats).chord;
      const targetPc = chordTones(nextChord)[1] ?? nextChord.root;
      const nextPool = positionLadder([targetPc], baseFret, maxFret);
      const targetP = nextPool.length ? pitch(nearestSpot(nextPool, walk.p)) : walk.p;
      const stepsLeft = Math.floor(beats / unit) - i;
      const p = targetP - stepsLeft * walk.dir;
      const s = [5, 4, 3, 2, 1, 0].find((str) => p - OPEN[str] >= 0 && p - OPEN[str] <= maxFret) ?? 3;
      spot = { s, f: Math.max(0, Math.min(maxFret, p - OPEN[s])) };
    } else if (kind === 'approach' && i % 4 === 3) {
      const nextChord = spanAt(allSpans, at + unit).chord;
      const ahead = positionLadder(chordTones(nextChord).slice(0, 3), baseFret, maxFret);
      const targetP = ahead.length ? pitch(nearestSpot(ahead, walk.p + walk.dir * 2)) : walk.p + 1;
      const p = targetP - 1;
      const s = [5, 4, 3, 2, 1, 0].find((str) => p - OPEN[str] >= 0 && p - OPEN[str] <= maxFret) ?? 3;
      spot = { s, f: Math.max(0, Math.min(maxFret, p - OPEN[s])) };
    } else if (chord !== lastChord) {
      spot = nearestSpot(chordLadder.length ? chordLadder : pool, walk.p + walk.dir);
      k = 0;
    } else {
      const idx = pool.findIndex((x) => pitch(x) === walk.p);
      if (idx < 0) {
        spot = nearestSpot(pool, walk.p + walk.dir * 2);
      } else {
        const delta = pat[k++ % pat.length];
        let to = idx + delta * walk.dir;
        if (to < 0 || to >= pool.length) {
          walk.dir *= -1;
          to = Math.max(0, Math.min(pool.length - 1, idx + Math.abs(delta) * walk.dir));
        }
        spot = pool[to];
      }
    }

    walk.p = pitch(spot);
    lastChord = chord;
    out.push({ at, d: unit, spots: [spot], vel: i % 2 === 0 ? 0.76 : 0.68 });
  }
  return out;
}

export function writeBars(
  chords: Chord[][],
  key: Key,
  beats: 3 | 4,
  wish: Wish,
  existing: Bar[],
  only?: number[],
): Bar[] {
  const allSpans = spansOf(chords, beats);
  const n = chords.length;
  const out: Bar[] = Array.from({ length: n }, (_, i) => ({
    seed: existing[i]?.seed ?? Math.floor(Math.random() * 1e9),
    notes: existing[i]?.notes ? structuredClone(existing[i].notes) : [],
    kept: existing[i]?.kept,
    style: existing[i]?.style,
  }));

  const isFresh = (i: number) => (only ? only.includes(i) : !out[i].kept);
  const onsets: Onset[] = [];
  const walk = { p: REGISTER_CENTER[wish.where] - 5, dir: 1 };

  for (let i = 0; i < n; i++) {
    if (!isFresh(i)) {
      for (const x of out[i].notes) {
        onsets.push({
          at: x.at,
          d: x.d,
          bar: i,
          style: 'melody',
          want: 0,
          strong: 0,
          last: false,
          acoustic: wish.acoustic,
          span: spanAt(allSpans, x.at),
          r: () => 0,
          shapes: [{ spots: x.spots, fixed: x }],
        });
      }
      continue;
    }

    const r = mulberry32(out[i].seed);
    const phraseR = mulberry32(out[Math.floor(i / 4) * 4].seed ^ 0x5eed);
    const end = i % 4 === 3 || i === n - 1;
    const style = wish.style !== 'mix' ? wish.style : pick(phraseR, MIX_ARCS)[end ? 3 : i % 4];
    out[i].style = style;
    out[i].notes = [];

    if (wish.room && i % 2 === 0 && n > 1) continue;

    if (style === 'open') {
      out[i].notes = openVoicingBar(i, allSpans, beats, wish, key, r);
      continue;
    }
    if (style === 'arpeggio' || style === 'scale' || style === 'skip' || style === 'approach' || style === 'chromatic') {
      out[i].notes = fingerBar(style, i, allSpans, beats, key, wish, walk, r);
      continue;
    }

    const bank = (end ? ENDINGS : RHYTHMS)[beats][wish.busy];
    const rhythm = pick(r, bank);
    const contour = pick(r, CONTOURS);
    const chordChangesInBar = allSpans
      .filter((s) => s.at > i * beats && s.at < (i + 1) * beats && !end)
      .map((s) => s.at - i * beats);
    const times = [...new Set([...rhythm, ...chordChangesInBar])].sort((a, b) => a - b);

    times.forEach((t, j) => {
      const at = i * beats + t;
      const d = (times[j + 1] ?? beats) - t;
      const span = spanAt(allSpans, at);
      const prevAt = j > 0 ? i * beats + times[j - 1] : -1;
      const firstOnChord = prevAt < span.at - 1e-6;
      onsets.push({
        at,
        d,
        bar: i,
        style,
        acoustic: wish.acoustic,
        span,
        next: spanAt(allSpans, at + d),
        r,
        shapes: [],
        want: REGISTER_CENTER[wish.where] + contour(times.length > 1 ? j / (times.length - 1) : 0) * 4.5,
        strong: firstOnChord ? 1 : t === 2 && beats === 4 ? 0.5 : 0,
        last: end && j === times.length - 1,
      });
    });
  }

  if (!onsets.length) return out;
  const shapes = solveVoiceLeading(onsets, key);

  onsets.forEach((o, i) => {
    const x = shapes[i];
    if (x.fixed) return;
    const prev = i > 0 ? shapes[i - 1] : null;
    const contiguous = !!prev && Math.abs(onsets[i - 1].at + onsets[i - 1].d - o.at) < 0.01;

    if (x.obliqueUp && x.spots.length >= 2) {
      // Acoustic pedal-steel oblique move: upper note rings while lower hammers up!
      const [low, ...held] = x.spots;
      const split = Math.min(0.5, o.d / 2);
      out[o.bar].notes.push(
        { at: o.at, d: split, spots: [low], vel: 0.68 },
        { at: o.at, d: o.d, spots: held, ring: true, vel: 0.76 },
        { at: o.at + split, d: o.d - split, spots: [{ s: low.s, f: low.f + x.obliqueUp }], how: 'hammer', ring: true, vel: 0.74 },
      );
      return;
    }

    const note: NoteEvent = { at: o.at, d: o.d, spots: x.spots, vel: o.strong ? 0.76 : 0.69 };
    const deltas =
      prev && contiguous && !prev.obliqueUp && sameStrings(prev, x)
        ? x.spots.map((p, k) => p.f - prev.spots[k].f)
        : null;
    if (deltas && deltas.every((v) => v !== 0 && Math.abs(v) <= 2 && Math.sign(v) === Math.sign(deltas[0]))) {
      if (prev?.near || (x.spots.length > 1 && o.r() < 0.55)) note.how = 'slide';
      else if (x.spots.length === 1 && o.d <= 1 && o.r() < 0.55) note.how = deltas[0] > 0 ? 'hammer' : 'pull';
    }
    out[o.bar].notes.push(note);
  });

  return out;
}

/** Move a single note to the nearest playable string/fret within [0, maxFret]. */
function refretNote(n: NoteEvent, semitones: number, maxFret: number): NoteEvent | null {
  for (const sOff of [0, 1, -1, 2, -2, 3, -3]) {
    const spots = n.spots.map((p) => {
      const targetS = p.s + sOff;
      if (targetS < 0 || targetS > 5) return { s: -1, f: -1 };
      const targetMidi = pitch(p) + semitones;
      return { s: targetS, f: targetMidi - OPEN[targetS] };
    });
    if (spots.every((p) => p.s >= 0 && p.f >= 0 && p.f <= maxFret)) {
      // Check finger stretch on simultaneous non-open notes
      const fretted = spots.filter((p) => p.f > 0).map((p) => p.f);
      const span = fretted.length > 1 ? Math.max(...fretted) - Math.min(...fretted) : 0;
      if (span <= 4) return { ...n, spots };
    }
  }
  return null;
}

/** Transpose an entire lick cleanly into a new tonic, keeping audio, tab, chords, and acoustic reach intact. */
export function transposeLickToTonic(lick: Lick, targetTonic: number): Lick {
  const by = shortestShift(lick.key.tonic, targetTonic);
  if (by === 0) return lick;
  const pattern = patternFor(lick.id, targetTonic);
  if (pattern) return pattern;
  const maxFret = lick.wish.acoustic ? ACOUSTIC_MAX_FRET : ELECTRIC_MAX_FRET;
  const newKey = transposeKey(lick.key, by);
  const newChords = lick.chords.map((b) => b.map((c) => transposeChord(c, by)));
  // The writer includes the changes in its automatic titles. Leave names
  // from the import editor and the original saved score untouched.
  let title = lick.title;
  if (lick.id.startsWith('custom-')) {
    const suffix = ' over ' + writeChords(lick.chords.slice(0, 4), lick.key);
    if (title.endsWith(suffix)) {
      title = title.slice(0, -suffix.length) + ' over ' + writeChords(newChords.slice(0, 4), newKey);
    }
  }

  const transposeBar = (b: Bar): Bar => {
    for (const oct of [0, -12, 12]) {
      const attempt = b.notes.map((n) => refretNote(n, by + oct, maxFret));
      if (attempt.every((x) => x !== null)) {
        return { ...b, notes: attempt as NoteEvent[] };
      }
    }
    // Fallback per-note octave wrap if a bar spans an unusually wide range
    return {
      ...b,
      notes: b.notes.map((n) => {
        for (const oct of [0, -12, 12]) {
          const r = refretNote(n, by + oct, maxFret);
          if (r) return r;
        }
        return {
          ...n,
          spots: n.spots.map((p) => {
            let f = p.f + by;
            while (f > maxFret && f >= 12) f -= 12;
            while (f < 0) f += 12;
            return { s: p.s, f: Math.min(maxFret, f) };
          }),
        };
      }),
    };
  };

  return {
    ...lick,
    title,
    teaches: lick.id.startsWith('blend-') ? lick.teaches : lick.teaches
      .replace(/\bopen[- ](?=[A-G](?:\b|#))/g,'')
      .replace(/\b([A-G][#♯b♭]?)(?:-natural)?(?=(?:m|maj|add|sus|dim)?\d*(?![\w#♯♭]))/g,
        (token,root,index,text)=>root==='A' && (index===0 || /[.!?] $/.test(text.slice(0,index))) ? token :
          noteName(parseNote(root)!+by,newKey)),
    key: newKey,
    chords: newChords,
    bars: lick.bars.map(transposeBar),
  };
}

export function nudgeNote(note: NoteEvent, bySteps: number, chord: Chord, key: Key, acoustic: boolean): NoteEvent {
  const maxFret = acoustic ? ACOUSTIC_MAX_FRET : ELECTRIC_MAX_FRET;
  const scale = scaleFor(chord, key);
  const spots = note.spots.map((p) => spotFor(p.s, stepScale(pitch(p), bySteps, scale)));
  if (spots.every((p) => p.f >= 0 && p.f <= maxFret)) {
    return { ...note, spots, how: undefined };
  }
  return note;
}

export function shiftNoteStrings(note: NoteEvent, byStrings: number, acoustic: boolean): NoteEvent {
  const maxFret = acoustic ? ACOUSTIC_MAX_FRET : ELECTRIC_MAX_FRET;
  const spots = note.spots.map((p) => {
    const s = p.s + byStrings;
    if (s < 0 || s > 5) return { s: -1, f: -1 };
    return { s, f: pitch(p) - OPEN[s] };
  });
  if (spots.every((p) => p.s >= 0 && p.f >= 0 && p.f <= maxFret)) {
    return { ...note, spots, how: undefined };
  }
  return note;
}

export interface InterpretedRequest {
  kind: 'lick' | 'routine';
  lick?: Lick;
  routine?: PracticeRoutine;
  summary: string;
}

/**
 * Plain-English musical & routine interpreter.
 * Examples:
 *  - "something sparse in thirds over G D Em C"
 *  - "Bryan Sutton fiddle line over A D E A"
 *  - "slow 3/4 waltz in sixths"
 *  - "20 minute practice routine: ear first then sixths in three keys"
 */
export function interpretPlainRequest(prompt: string, currentKey: Key, fallbackChords = '1 5 6m 4'): InterpretedRequest {
  const low = prompt.toLowerCase();

  // Detect practice routine request
  if (/\b(routine|session|workout|schedule|minutes?|mins?|warm[\s-]?up)\b/.test(low)) {
    const minMatch = /(\d+)\s*(?:min|minute)/i.exec(prompt);
    const totalMin = Math.max(10, Math.min(90, Number(minMatch?.[1] ?? 20)));
    const ear = /\b(ear|listen|blind|by ear)\b/.test(low);
    const threeKeys = /\b(key|keys|transpos|three|3)\b/.test(low);
    const wantSixths = /\bsixth/.test(low);
    const wantThirds = /\bthird/.test(low);
    const wantFiddle = /\b(fiddle|violin|bluegrass|sutton)\b/.test(low);
    const wantSpeed = /\b(speed|fast|chromatic)\b/.test(low);

    const steps: PracticeRoutine['steps'] = [];
    const per = Math.max(3, Math.round(totalMin / 4));
    steps.push({
      label: ear ? 'Ear-first listening & neck finding' : 'Musical arpeggio warm-up over changes',
      kind: ear ? 'ear' : 'fingers',
      style: wantSpeed ? 'chromatic' : 'arpeggio',
      minutes: per,
      tempoPct: 70,
      earFirst: ear,
      note: ear ? 'Hide the tab, listen at 70%, find the anchor notes by ear before peeking.' : 'Steady, quiet right hand over real four-chord changes.',
    });
    steps.push({
      label: wantThirds ? 'Singing thirds & voice leading' : wantSixths ? 'Parallel sixths through changes' : wantFiddle ? 'Fiddle melody on guitar tab' : 'Double stops & oblique steel moves',
      kind: 'fingers',
      style: wantThirds ? 'thirds' : wantSixths ? 'sixths' : wantFiddle ? 'fiddle' : 'steel',
      minutes: per,
      tempoPct: 75,
      note: 'Aim for both voices ringing evenly; let clean reps raise the tempo automatically.',
    });
    if (threeKeys) {
      steps.push({
        label: 'Prove it in two new keys (+4th, −2nd)',
        kind: 'transpose',
        minutes: per,
        tempoPct: 80,
        keyShift: 5,
        note: 'Try the other key buttons above the tab. The home key stays put.',
      });
    } else {
      steps.push({
        label: 'Repertoire & record-back check',
        kind: 'repertoire',
        minutes: per,
        tempoPct: 85,
        note: 'Record one pass on acoustic and play Original vs. Mine back to back.',
      });
    }
    steps.push({
      label: 'Discover & refine taste',
      kind: 'discover',
      minutes: Math.max(3, totalMin - per * 3),
      note: 'Swipe a few fresh ideas so the feed keeps dialing in your personal voice.',
    });

    const routine: PracticeRoutine = {
      id: `routine-${Date.now().toString(36)}`,
      name: prompt.trim().slice(0, 48) || 'Custom Practice Routine',
      description: `${totalMin} min · built from your request`,
      steps,
      createdAt: Date.now(),
    };
    return { kind: 'routine', routine, summary: `Built a ${totalMin}-minute practice routine (${steps.length} focused blocks).` };
  }

  // Extract chords if user wrote "over G D Em C" or "on A E F#m D"
  const overMatch = /\b(?:over|on|for|chords?:?)\s+([A-G1-7][^.!?\n]*)/i.exec(prompt);
  let chordText = overMatch ? overMatch[1].trim() : '';
  // Trim trailing English words from chord slice
  if (chordText) {
    const tokens = chordText.split(/\s+/);
    const kept: string[] = [];
    for (const tok of tokens) {
      if (/^(?:at|and|in|for|with|then|a[n]?other|\d{2,3}(?:bpm)?)$/i.test(tok)) break;
      if (tok === '|') continue;
      const test = readChords(tok, currentKey);
      if (test.bars.length && !test.bad.length) kept.push(tok);
      else break;
    }
    chordText = kept.join(' ');
  }
  const parsed = readChords(chordText || fallbackChords, currentKey);
  const bars = parsed.bars.length ? parsed.bars.slice(0, 16) : readChords(fallbackChords, currentKey).bars;
  const key = /[A-Ga-g]/.test(chordText || fallbackChords) ? guessKey(bars) : currentKey;

  let style: LineStyle = 'mix';
  if (/\bsixth/.test(low)) style = 'sixths';
  else if (/\bthird/.test(low)) style = 'thirds';
  else if (/\b(steel|pedal|leisz|oblique)\b/.test(low)) style = 'steel';
  else if (/\b(fiddle|violin|bluegrass|sutton|americana|reel)\b/.test(low)) style = 'fiddle';
  else if (/\b(open|ring|ringing|mills|ambient|chordal)\b/.test(low)) style = 'open';
  else if (/\b(arpeggio|arpeggios|fingerpick)\b/.test(low)) style = 'arpeggio';
  else if (/\b(skip|string skip)\b/.test(low)) style = 'skip';
  else if (/\b(chromatic|speed|fast run)\b/.test(low)) style = 'chromatic';
  else if (/\b(scale|mode|dorian|mixolydian|lydian)\b/.test(low)) style = 'scale';
  else if (/\b(approach|enclosure)\b/.test(low)) style = 'approach';
  else if (/\b(melody|singing|vocal|lyrical|knopfler|hymn)\b/.test(low)) style = 'melody';

  const busy: 1 | 2 | 3 = /\b(sparse|spacious|quiet|minimal|room|breathing|slow|serene|unhurried|hymn)\b/.test(low)
    ? 1
    : /\b(busy|flowing|fast|lively|driving|chromatic|running)\b/.test(low)
      ? 3
      : 2;

  const where: 'low' | 'middle' | 'high' = /\b(low|warm|bass|deep)\b/.test(low)
    ? 'low'
    : /\b(high|bright|up the neck|singing high)\b/.test(low)
      ? 'high'
      : 'middle';

  const beats: 3 | 4 = /\b(3\/4|waltz|three)\b/.test(low) ? 3 : 4;
  const bpm = Number(/\b(\d{2,3})\s*bpm\b/.exec(low)?.[1]);
  const tempo = bpm >= 25 && bpm <= 260 ? bpm : style === 'chromatic' ? 104 : style === 'fiddle' ? 92 : beats === 3 ? 98 : busy === 1 ? 70 : 78;
  const wish: Wish = { style, busy, where, acoustic: !/\belectric\b/.test(low), room: /\bsinger|fills?|space\b/.test(low) };
  const seedBase = Math.floor(Math.random() * 1e9);
  const blanks: Bar[] = bars.map((_, i) => ({ seed: seedBase + i * 7919, notes: [] }));
  const written = writeBars(bars, key, beats, wish, blanks);

  const labelMap: Record<LineStyle, string> = {
    mix: 'Acoustic Voice-Led Line',
    sixths: 'Singing Sixths',
    thirds: 'Melodic Thirds',
    steel: 'Oblique Steel Moves',
    melody: 'Lyrical Acoustic Line',
    open: 'Open Ringing Voicings',
    fiddle: 'Fiddle Line on Guitar',
    arpeggio: 'Musical Arpeggios',
    scale: 'Chord-Tone Flow',
    skip: 'String-Skip Line',
    approach: 'Approach-Note Line',
    chromatic: 'Chromatic Speed Line',
  };

  const lick: Lick = {
    id: `custom-${Date.now().toString(36)}`,
    title: `${labelMap[style]} over ${writeChords(bars.slice(0, 4), key)}`,
    subtitle: prompt.trim().slice(0, 96) || 'Written directly over your chord progression',
    touchstone: style === 'fiddle' ? 'Fiddle on guitar · custom request' : 'Custom acoustic line',
    teaches: 'Tap any bar to loop or rewrite it, or tap any individual note to reshape pitch and string.',
    length: bars.length >= 8 ? 'solo' : bars.length >= 5 ? 'long' : 'short',
    defaultVoice: style === 'fiddle' ? 'violin' : 'steel',
    key,
    beats,
    tempo,
    chords: bars,
    bars: written,
    wish,
    skills: [labelMap[style], 'Voice leading'],
    features: [`skill:${style}`, `density:${busy === 1 ? 'sparse' : busy === 3 ? 'flowing' : 'medium'}`, 'voice:guitar'],
    custom: true,
    createdAt: Date.now(),
  };

  return { kind: 'lick', lick, summary: `Wrote ${labelMap[style].toLowerCase()} over ${writeChords(bars, key)}.` };
}

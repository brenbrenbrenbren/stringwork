import type { Chord, Key, Span, Spot } from './types';

/** Standard guitar tuning MIDI: E2, A2, D3, G3, B3, E4 */
export const OPEN = [40, 45, 50, 55, 59, 64] as const;

const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_MAJORS = new Set([1, 3, 5, 8, 10]); // Db, Eb, F, Ab, Bb
const DEGREES = ['1', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7'];
const DEGREE_SEMITONES: Record<string, number> = { '1': 0, '2': 2, '3': 4, '4': 5, '5': 7, '6': 9, '7': 11 };
const ROLE_NAMES = ['root', '♭9', '9', '♭3', '3rd', '4th', '♭5', '5th', '♯5', '6th', '♭7', 'maj7'];

export const mod12 = (n: number): number => ((n % 12) + 12) % 12;

export const pitch = (spot: Spot): number => OPEN[spot.s] + spot.f;

export function shortestShift(fromTonic: number, toTonic: number): number {
  return ((toTonic - fromTonic + 17) % 12) - 5; // range -5..+6
}

export function usesFlats(k: Key): boolean {
  return (k.minor && k.tonic === 3) || FLAT_MAJORS.has(mod12(k.minor ? k.tonic + 3 : k.tonic));
}

export function noteName(pc: number, k: Key): string {
  return (usesFlats(k) ? FLATS : SHARPS)[mod12(pc)];
}

export function keyName(k: Key): string {
  return noteName(k.tonic, k) + (k.minor ? 'm' : '');
}

export function parseNote(s: string): number | null {
  const m = /^([A-Ga-g])([#b♯♭]?)$/.exec(s.trim());
  if (!m) return null;
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0;
  return mod12(LETTER[m[1].toUpperCase()] + acc);
}

export function parseKey(s: string): Key | null {
  const m = /^([A-Ga-g][#b♯♭]?)\s*(m|min|minor)?$/i.exec(s.trim());
  if (!m) return null;
  const tonic = parseNote(m[1]);
  if (tonic === null) return null;
  return { tonic, minor: !!m[2] };
}

export function transposeKey(k: Key, semitones: number): Key {
  return { tonic: mod12(k.tonic + semitones), minor: k.minor };
}

export function parseChord(s: string): Chord | null {
  const clean = s.trim();
  const m = /^([A-Ga-g][#b♯♭]?)([^/\s]*)(?:\/([A-Ga-g][#b♯♭]?))?$/.exec(clean);
  if (!m) return null;
  if (!/^(m|min|maj|M|dim|aug|sus|add|no|[-+°ø#b()\d])*$/.test(m[2])) return null;
  const root = parseNote(m[1]);
  if (root === null) return null;
  const bass = m[3] ? parseNote(m[3]) : null;
  return {
    root,
    quality: m[2].replace(/^(min|-)/, 'm'),
    bass,
  };
}

export function transposeChord(c: Chord, semitones: number): Chord {
  return {
    root: mod12(c.root + semitones),
    quality: c.quality,
    bass: c.bass === null ? null : mod12(c.bass + semitones),
  };
}

export function chordName(c: Chord, k: Key): string {
  return noteName(c.root, k) + c.quality + (c.bass === null ? '' : '/' + noteName(c.bass, k));
}

export function nashville(c: Chord, k: Key): string {
  const home = k.minor ? mod12(k.tonic + 3) : k.tonic;
  const deg = (pc: number) => DEGREES[mod12(pc - home)];
  const raw = deg(c.root) + c.quality + (c.bass === null ? '' : '/' + deg(c.bass));
  return raw.replace(/(?<=\d[^\s/]*)(\d+)/g, (digits) =>
    digits.replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]),
  );
}

/** Chord pitch classes: root, 3rd/sus, 5th, plus 7th/6th/9th extensions. */
export function chordTones(c: Chord): number[] {
  const q = c.quality;
  const maj7 = /maj|M7|M9/.test(q);
  const minor = /^m(?!aj)/.test(q);
  const dim = /dim|°/.test(q);
  const sus = /sus/.test(q);
  const out = [
    0,
    sus ? (/sus2/.test(q) ? 2 : 5) : minor || dim ? 3 : 4,
    dim || /b5|ø/.test(q) ? 6 : /aug|\+|#5/.test(q) ? 8 : 7,
  ];
  if (/ø/.test(q)) out[1] = 3;
  if (maj7) out.push(11);
  else if (/7|9|11|13/.test(q) && !/add/.test(q)) out.push(dim ? 9 : 10);
  if (/6/.test(q)) out.push(9);
  if (/9|add2/.test(q)) out.push(2);
  return out.map((n) => mod12(n + c.root));
}

/** Key's natural scale, gently inflected to embrace secondary/borrowed chords (e.g. bVII, IVm, II7). */
export function scaleFor(c: Chord, k: Key): number[] {
  const home = (k.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map((n) => mod12(n + k.tonic));
  const tones = chordTones(c);
  for (const t of tones) {
    if (home.includes(t)) continue;
    const rel = mod12(t - c.root);
    const dir = [3, 6, 10].includes(rel) ? 1 : -1;
    const canReplace = (n: number) => home.includes(n) && !tones.includes(n);
    const victim = [mod12(t + dir), mod12(t - dir)].find(canReplace);
    if (victim === undefined) home.push(t);
    else home[home.indexOf(victim)] = t;
  }
  return [...new Set(home)].sort((a, b) => a - b);
}

/** Parse chord progressions like "G D Em C", "A | E/G# | F#m7 | Dadd9", "1 5 6m 4", or "G D C,D G". */
export function readChords(text: string, k: Key): { bars: Chord[][]; bad: string[] } {
  const bad: string[] = [];
  const home = k.minor ? mod12(k.tonic + 3) : k.tonic;
  const parseToken = (tok: string): Chord | null => {
    const num = /^([b#♭♯]?)([1-7])(.*?)(?:\/([b#♭♯]?)([1-7]))?$/.exec(tok);
    if (num) {
      const deg = (acc: string, n: string) =>
        mod12(home + DEGREE_SEMITONES[n] + (acc === '' ? 0 : /[b♭]/.test(acc) ? -1 : 1));
      const base = parseChord(`C${num[3]}`);
      if (!base) return null;
      return { ...base, root: deg(num[1], num[2]), bass: num[5] ? deg(num[4], num[5]) : null };
    }
    const normalized = tok[0].toUpperCase() + tok.slice(1).replace(/\/([a-g])/, (_, x: string) => `/${x.toUpperCase()}`);
    return parseChord(normalized);
  };

  const cells = (/[|\n]/.test(text)
    ? text.split(/[|\n]/).map((c) => c.trim().split(/[\s,]+/))
    : text
        .trim()
        .replace(/\s*,\s*/g, ',')
        .split(/\s+/)
        .map((c) => c.split(',')))
    .map((cell) => cell.filter((t) => t && !/^[-–—]+$/.test(t)))
    .filter((cell) => cell.length > 0);

  const bars = cells
    .map((cell) =>
      cell.flatMap((tok) => {
        const c = parseToken(tok);
        if (!c) bad.push(tok);
        return c ? [c] : [];
      }),
    )
    .filter((b) => b.length > 0);

  return { bars, bad };
}

export function writeChords(bars: Chord[][], k: Key): string {
  return bars.map((b) => b.map((c) => chordName(c, k)).join(',')).join(' ');
}

export function guessKey(bars: Chord[][]): Key {
  let best: Key = { tonic: 9, minor: false };
  let top = -1e9;
  const all = bars.flat();
  if (!all.length) return best;
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const minor of [false, true]) {
      const scale = (minor ? [0, 2, 3, 5, 7, 8, 10, 11] : [0, 2, 4, 5, 7, 9, 11]).map((n) => mod12(n + tonic));
      let score = 0;
      all.forEach((c, i) => {
        const isMinor = /^m(?!aj)/.test(c.quality);
        const tones = chordTones(c).slice(0, 3);
        score += tones.filter((t) => scale.includes(t)).length - 3;
        if (c.root === tonic && isMinor === minor) {
          score += i === 0 ? 1.8 : i === all.length - 1 ? 1.2 : 0.5;
        }
      });
      if (minor) score -= 0.25;
      if (score > top) {
        top = score;
        best = { tonic, minor };
      }
    }
  }
  return best;
}

export function spansOf(bars: Chord[][], beats: number): Span[] {
  return bars
    .flatMap((b, i) =>
      b.map((chord, j) => {
        const cut = (n: number) => Math.round((n / b.length) * beats * 2) / 2;
        return { at: i * beats + cut(j), d: cut(j + 1) - cut(j), chord };
      }),
    )
    .filter((s) => s.d > 0);
}

export function spanAt(all: Span[], at: number): Span {
  let i = all.length - 1;
  while (i > 0 && all[i].at > at + 1e-6) i--;
  return all[i];
}

export function noteRole(midi: number, c: Chord): string {
  return ROLE_NAMES[mod12(midi - c.root)];
}

/** Default contrasting practice keys: home (0), up a fourth (+5), down a whole step (-2). */
export const MASTERY_SHIFTS = [0, 5, -2] as const;

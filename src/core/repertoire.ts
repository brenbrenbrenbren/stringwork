import { editions } from './editions';
import { readChords } from './theory';
import type { Bar, Key, Lick, NoteEvent } from './types';

const KEY_A: Key = { tonic: 9, minor: false };
const KEY_FSM: Key = { tonic: 6, minor: true };

function packBars(notes: NoteEvent[], barCount: number, beats: 3 | 4, style: Lick['wish']['style']): Bar[] {
  return Array.from({ length: barCount }, (_, i) => ({
    seed: (i + 1) * 1013 + barCount * 37,
    style,
    kept: true,
    notes: notes.filter((n) => Math.floor(n.at / beats + 1e-6) === i),
  }));
}

function makeLick(spec: {
  id: string;
  title: string;
  subtitle: string;
  touchstone: string;
  teaches: string;
  length: Lick['length'];
  defaultVoice?: 'steel' | 'violin';
  key?: Key;
  beats?: 3 | 4;
  tempo: number;
  chords: string;
  style: Lick['wish']['style'];
  busy: 1 | 2 | 3;
  where: 'low' | 'middle' | 'high';
  skills: string[];
  features: string[];
  notes: NoteEvent[];
}): Lick {
  const key = spec.key ?? KEY_A;
  const beats = spec.beats ?? 4;
  const parsed = readChords(spec.chords, key);
  return {
    id: spec.id,
    title: spec.title,
    subtitle: spec.subtitle,
    touchstone: spec.touchstone,
    teaches: spec.teaches,
    length: spec.length,
    defaultVoice: spec.defaultVoice ?? 'steel',
    key,
    beats,
    tempo: spec.tempo,
    chords: parsed.bars,
    bars: packBars(spec.notes, parsed.bars.length, beats, spec.style),
    wish: { style: spec.style, busy: spec.busy, where: spec.where, acoustic: true, room: false },
    skills: spec.skills,
    features: spec.features,
  };
}

// Keep the performance on the notes so edits, exports and key changes travel with it.
function lead(at: number, d: number, s: number, f: number, vel: number, offsetMs: number,
              how?: NoteEvent['how'], releaseOffsetMs?: number): NoteEvent {
  return { at, d, spots: [{s, f}], vel, offsetMs, how, releaseOffsetMs };
}

export const PICKED_RUN = makeLick({
  id: 'late-turn', title: 'Late Turn',
  subtitle: 'A four-bar answer for the gap after a vocal line.',
  touchstone: 'Flatpicked country', length: 'short', tempo: 104,
  teaches: 'Let the high A hang. Catch its last sixteenth with a pull-off, then take the same turn down to the fourth string.',
  chords: 'A | D | Bm7 E7 | A', style: 'fiddle', busy: 2, where: 'middle',
  skills: ['Crosspicking', 'Pull-offs', 'Voice leading'],
  features: ['style:country', 'skill:run', 'skill:fiddle', 'skill:voice-leading', 'skill:skip', 'density:medium', 'length:short'],
  notes: [
    lead(0, .75, 3,6,.766, 0), lead(.75,.25, 4,5,.586,10), lead(1,.5, 4,7,.735, 5),
    lead(1.5,.5, 4,5,.650, 7,'pull'), lead(2,.75, 5,5,.788,19,undefined,-15), lead(2.75,.25, 5,4,.663,21,'pull'),
    lead(3,.5, 4,5,.640, 0), lead(3.5,.5, 3,6,.624,-7),
    lead(4,.86, 3,7,.755,13,'slide',-15), lead(5,.5, 2,7,.701, 7), lead(5.5,.25, 3,6,.590, 5),
    lead(5.75,.25, 3,7,.683, 0,'hammer'), lead(6,.5, 4,7,.780,11), lead(6.5,.5, 4,5,.695,11,'pull'),
    lead(7,.5, 3,7,.690, 4), lead(7.5,.5, 2,7,.615,-2,undefined,-15),
    lead(8,.75, 3,4,.760, 8), lead(8.75,.25, 3,7,.675, 4), lead(9,.5, 3,6,.610, 1,'pull'),
    lead(9.5,.5, 2,7,.635,-7,undefined,-15), lead(10,.5, 2,6,.780, 6,undefined,-15), lead(10.5,.5, 3,4,.677, 9),
    lead(11,.25, 3,7,.735,15), lead(11.25,.25, 3,6,.666,15,'pull'), lead(11.5,.5, 3,4,.590, 7,'pull'),
    lead(12,.75, 3,6,.730,11,'slide'), lead(12.75,.25, 4,5,.576, 0), lead(13,.5, 4,7,.687,-6,undefined,-15),
    lead(13.5,.5, 3,6,.592,-6), lead(14,1.6, 5,5,.714,20,undefined,45),
  ],
});

/**
 * Curated starter repertoire in home key A.
 * Every piece is stored purely as editable notes & guitar tab (zero bends, acoustic-friendly frets 0..12).
 */
export const STARTER_REPERTOIRE: Lick[] = [
  PICKED_RUN,
  // 1. Audition flagship: Blake Mills / Greg Leisz-without-cliches singing sixths & open voice leading
  makeLick({
    id: 'singing-sixths-open-voice-leading',
    title: 'Singing Sixths & Open Shimmer',
    subtitle: 'Unhurried double stops that let open strings halo each chord change',
    touchstone: 'Blake Mills · unhurried singer-songwriter',
    teaches: 'Carry parallel sixths across the barline, then release into ringing open strings on F#m7 and Dadd9.',
    length: 'long',
    tempo: 72,
    chords: 'A | E/G# | F#m7 | Dadd9 | A',
    style: 'sixths',
    busy: 2,
    where: 'middle',
    skills: ['Sixths', 'Voice leading', 'Open strings', 'Hammer-ons'],
    features: ['skill:sixths', 'skill:voice-leading', 'skill:open', 'density:sparse', 'feel:serene', 'length:long', 'voice:guitar'],
    notes: [
      // Bar 1: A
      { at: 0, d: 3.5, spots: [{ s: 1, f: 0 }], ring: true, vel: 0.62 },
      { at: 0, d: 1.5, spots: [{ s: 3, f: 6 }, { s: 5, f: 5 }], vel: 0.76 },
      { at: 1.5, d: 0.5, spots: [{ s: 5, f: 7 }], how: 'hammer', vel: 0.68 },
      { at: 2, d: 1, spots: [{ s: 5, f: 5 }], how: 'pull', vel: 0.65 },
      { at: 2, d: 1.5, spots: [{ s: 4, f: 5 }], ring: true, vel: 0.60 },
      { at: 3, d: 1, spots: [{ s: 3, f: 4 }, { s: 5, f: 4 }], vel: 0.72 },
      // Bar 2: E/G#
      { at: 4, d: 3.5, spots: [{ s: 0, f: 4 }], ring: true, vel: 0.60 },
      { at: 4, d: 1, spots: [{ s: 3, f: 4 }, { s: 5, f: 4 }], vel: 0.74 },
      { at: 5, d: 0.5, spots: [{ s: 3, f: 6 }, { s: 5, f: 5 }], how: 'slide', vel: 0.68 },
      { at: 5.5, d: 0.5, spots: [{ s: 3, f: 4 }, { s: 5, f: 4 }], how: 'slide', vel: 0.64 },
      { at: 6, d: 1, spots: [{ s: 2, f: 6 }, { s: 4, f: 5 }], vel: 0.70 },
      { at: 7, d: 1, spots: [{ s: 4, f: 7 }], how: 'slide', vel: 0.74 },
      // Bar 3: F#m7
      { at: 8, d: 3.5, spots: [{ s: 0, f: 2 }], ring: true, vel: 0.60 },
      { at: 8, d: 1.5, spots: [{ s: 3, f: 2 }, { s: 5, f: 0 }], ring: true, vel: 0.74 },
      { at: 9.5, d: 0.5, spots: [{ s: 4, f: 2 }], vel: 0.68 },
      { at: 10, d: 1, spots: [{ s: 4, f: 0 }], how: 'pull', ring: true, vel: 0.64 },
      { at: 11, d: 0.5, spots: [{ s: 3, f: 2 }, { s: 4, f: 2 }], vel: 0.71 },
      { at: 11.5, d: 0.5, spots: [{ s: 3, f: 4 }], how: 'hammer', vel: 0.65 },
      // Bar 4: Dadd9
      { at: 12, d: 3.5, spots: [{ s: 2, f: 0 }], ring: true, vel: 0.62 },
      { at: 12, d: 1, spots: [{ s: 3, f: 2 }, { s: 5, f: 0 }], ring: true, vel: 0.74 },
      { at: 13, d: 1, spots: [{ s: 5, f: 2 }], how: 'hammer', vel: 0.74 },
      { at: 14, d: 1, spots: [{ s: 5, f: 0 }], how: 'pull', vel: 0.67 },
      { at: 14, d: 1.5, spots: [{ s: 4, f: 2 }], ring: true, vel: 0.66 },
      { at: 15, d: 1, spots: [{ s: 4, f: 3 }], vel: 0.68 },
      // Bar 5: A cadence
      { at: 16, d: 3.5, spots: [{ s: 1, f: 0 }, { s: 3, f: 2 }, { s: 4, f: 2 }, { s: 5, f: 0 }], ring: true, vel: 0.72 },
    ],
  }),

  // 2. High Lonesome Fiddle Line (Fiddle on Guitar — always Guitar Tab, plays great on Violin OR Guitar!)
  makeLick({
    id: 'high-lonesome-fiddle-line',
    title: 'High Lonesome Fiddle Line',
    subtitle: 'Lyrical Americana fiddle melody mapped cleanly to guitar tab with double-stop drone',
    touchstone: 'Bryan Sutton · Stuart Duncan Americana fiddle',
    teaches: 'Let cross-picked eighth notes flow smoothly across strings 4 and 5, landing on the open-E drone double stop.',
    length: 'short',
    defaultVoice: 'violin',
    tempo: 92,
    chords: 'A | D | E | A',
    style: 'fiddle',
    busy: 2,
    where: 'high',
    skills: ['Fiddle on guitar', 'Position shift', 'Double stops', 'Legato'],
    features: ['skill:fiddle', 'skill:melody', 'skill:position-shift', 'density:medium', 'feel:lively', 'length:short', 'voice:fiddle'],
    notes: [
      // Bar 1: A
      { at: 0, d: 0.5, spots: [{ s: 5, f: 0 }], vel: 0.68 },
      { at: 0.5, d: 0.5, spots: [{ s: 5, f: 2 }], how: 'hammer', vel: 0.72 },
      { at: 1, d: 1.5, spots: [{ s: 5, f: 5 }], how: 'slide', vel: 0.80 },
      { at: 2.5, d: 0.5, spots: [{ s: 5, f: 7 }], how: 'hammer', vel: 0.74 },
      { at: 3, d: 0.5, spots: [{ s: 5, f: 9 }], how: 'slide', vel: 0.82 },
      { at: 3.5, d: 0.5, spots: [{ s: 5, f: 7 }], how: 'pull', vel: 0.74 },
      // Bar 2: D
      { at: 4, d: 1, spots: [{ s: 5, f: 5 }], how: 'slide', vel: 0.78 },
      { at: 5, d: 1.5, spots: [{ s: 5, f: 2 }], how: 'slide', vel: 0.82 },
      { at: 6.5, d: 0.5, spots: [{ s: 4, f: 3 }], vel: 0.70 },
      { at: 7, d: 0.5, spots: [{ s: 4, f: 5 }], how: 'hammer', vel: 0.73 },
      { at: 7.5, d: 0.5, spots: [{ s: 5, f: 2 }], vel: 0.76 },
      // Bar 3: E
      { at: 8, d: 1, spots: [{ s: 5, f: 4 }], how: 'slide', vel: 0.80 },
      { at: 9, d: 0.5, spots: [{ s: 5, f: 7 }], vel: 0.78 },
      { at: 9.5, d: 1, spots: [{ s: 5, f: 12 }], how: 'slide', vel: 0.84 },
      { at: 10.5, d: 0.5, spots: [{ s: 5, f: 10 }], how: 'pull', vel: 0.76 },
      { at: 11, d: 0.5, spots: [{ s: 5, f: 7 }], how: 'slide', vel: 0.74 },
      { at: 11.5, d: 0.5, spots: [{ s: 5, f: 4 }], how: 'slide', vel: 0.72 },
      // Bar 4: A drone double stop
      { at: 12, d: 3.5, spots: [{ s: 4, f: 5 }, { s: 5, f: 5 }], ring: true, vel: 0.80 },
    ],
  }),

  // 3. Mark Knopfler clean thirds & string skips
  makeLick({
    id: 'cascading-thirds-skips',
    title: 'Cascading Thirds & String Skips',
    subtitle: 'Vocal fingerstyle dyads broken into crisp, singing intervals',
    touchstone: 'Mark Knopfler · clean fingerstyle',
    teaches: 'Aim for identical weight on both fingers of each third, then open up space with a quiet string skip.',
    length: 'short',
    tempo: 78,
    chords: 'A | D | Bm7 | E',
    style: 'thirds',
    busy: 2,
    where: 'middle',
    skills: ['Thirds', 'String skips', 'Voice leading'],
    features: ['skill:thirds', 'skill:skip', 'density:sparse', 'feel:serene', 'length:short', 'voice:guitar'],
    notes: [
      // Bar 1: A
      { at: 0, d: 1, spots: [{ s: 3, f: 2 }, { s: 4, f: 2 }], vel: 0.74 },
      { at: 1, d: 0.5, spots: [{ s: 3, f: 4 }, { s: 4, f: 3 }], how: 'slide', vel: 0.70 },
      { at: 1.5, d: 1, spots: [{ s: 3, f: 6 }, { s: 4, f: 5 }], how: 'slide', vel: 0.78 },
      { at: 2.5, d: 0.5, spots: [{ s: 5, f: 5 }], vel: 0.72 },
      { at: 3, d: 1, spots: [{ s: 3, f: 6 }], ring: true, vel: 0.66 },
      // Bar 2: D
      { at: 4, d: 1.5, spots: [{ s: 3, f: 7 }, { s: 4, f: 7 }], vel: 0.78 },
      { at: 5.5, d: 0.5, spots: [{ s: 5, f: 5 }], vel: 0.72 },
      { at: 6, d: 1, spots: [{ s: 3, f: 7 }], vel: 0.68 },
      { at: 7, d: 1, spots: [{ s: 4, f: 7 }, { s: 5, f: 5 }], vel: 0.74 },
      // Bar 3: Bm7
      { at: 8, d: 1, spots: [{ s: 3, f: 4 }, { s: 4, f: 3 }], vel: 0.75 },
      { at: 9, d: 0.5, spots: [{ s: 5, f: 2 }], vel: 0.70 },
      { at: 9.5, d: 0.5, spots: [{ s: 5, f: 0 }], how: 'pull', vel: 0.65 },
      { at: 10, d: 1, spots: [{ s: 3, f: 2 }, { s: 4, f: 3 }], vel: 0.70 },
      { at: 11, d: 1, spots: [{ s: 4, f: 2 }], vel: 0.68 },
      // Bar 4: E
      { at: 12, d: 1.5, spots: [{ s: 3, f: 1 }, { s: 4, f: 0 }], ring: true, vel: 0.74 },
      { at: 13.5, d: 0.5, spots: [{ s: 3, f: 2 }], how: 'hammer', vel: 0.68 },
      { at: 14, d: 2, spots: [{ s: 3, f: 4 }, { s: 4, f: 5 }], how: 'slide', vel: 0.76 },
    ],
  }),

  // 4. Oblique pedal steel moves on acoustic (zero bends!)
  makeLick({
    id: 'oblique-steel-no-bends',
    title: 'Oblique Steel Moves (Acoustic)',
    subtitle: 'Pedal-steel voice motion achieved by hammering an inner voice under a ringing treble note',
    touchstone: 'Greg Leisz · inventive country-soul',
    teaches: 'Hold the high note rock-steady while your index or ring finger hammers the lower note up into the chord.',
    length: 'short',
    tempo: 74,
    chords: 'A | C#m7 | D | E',
    style: 'steel',
    busy: 1,
    where: 'middle',
    skills: ['Double stops', 'Oblique motion', 'Hammer-ons'],
    features: ['skill:steel', 'skill:double-stops', 'density:sparse', 'feel:serene', 'length:short', 'voice:guitar'],
    notes: [
      // Bar 1: A — hold E4 (s5 f0), hammer B3->C#4 (s4 f0->f2)
      { at: 0, d: 2.5, spots: [{ s: 5, f: 0 }], ring: true, vel: 0.72 },
      { at: 0, d: 0.5, spots: [{ s: 4, f: 0 }], vel: 0.68 },
      { at: 0.5, d: 2, spots: [{ s: 4, f: 2 }], how: 'hammer', ring: true, vel: 0.74 },
      { at: 2.5, d: 1.5, spots: [{ s: 3, f: 6 }, { s: 4, f: 5 }], vel: 0.70 },
      // Bar 2: C#m7 — hold G#4 (s5 f4), slide B3->C#4 (s3 f4->f6)
      { at: 4, d: 2.5, spots: [{ s: 5, f: 4 }], ring: true, vel: 0.74 },
      { at: 4, d: 0.5, spots: [{ s: 3, f: 4 }], vel: 0.68 },
      { at: 4.5, d: 2, spots: [{ s: 3, f: 6 }], how: 'slide', ring: true, vel: 0.73 },
      { at: 6.5, d: 1.5, spots: [{ s: 4, f: 5 }, { s: 5, f: 4 }], vel: 0.68 },
      // Bar 3: D — hold A4 (s5 f5), hammer E4->F#4 (s4 f5->f7)
      { at: 8, d: 2.5, spots: [{ s: 5, f: 5 }], ring: true, vel: 0.76 },
      { at: 8, d: 0.5, spots: [{ s: 4, f: 5 }], vel: 0.70 },
      { at: 8.5, d: 2, spots: [{ s: 4, f: 7 }], how: 'hammer', ring: true, vel: 0.75 },
      { at: 10.5, d: 1.5, spots: [{ s: 3, f: 7 }, { s: 4, f: 7 }], vel: 0.70 },
      // Bar 4: E — hold B4 (s5 f7), slide F#4->G#4 (s4 f7->f9)
      { at: 12, d: 3.5, spots: [{ s: 5, f: 7 }], ring: true, vel: 0.76 },
      { at: 12, d: 0.5, spots: [{ s: 4, f: 7 }], vel: 0.70 },
      { at: 12.5, d: 3, spots: [{ s: 4, f: 9 }], how: 'slide', ring: true, vel: 0.78 },
    ],
  }),

  // 5. Mixolydian Porch Waltz (3/4 — modal flavor in the fingers without theory jargon!)
  makeLick({
    id: 'mixolydian-porch-waltz',
    title: 'Porch Waltz (♭7 Color in 3/4)',
    subtitle: 'Sweet country waltz that slips naturally from major into the flat-seven chord',
    touchstone: 'Americana waltz · Bryan Sutton',
    teaches: 'Feel the G-natural lean effortlessly on beat one of bar two — gets Mixolydian into your hands by ear.',
    length: 'short',
    beats: 3,
    tempo: 104,
    chords: 'A | G | D | A',
    style: 'melody',
    busy: 2,
    where: 'middle',
    skills: ['Modal ear', 'Waltz feel', 'Double stops'],
    features: ['skill:scale', 'skill:melody', 'density:medium', 'feel:waltz', 'length:short', 'voice:guitar'],
    notes: [
      // Bar 1: A (3 beats)
      { at: 0, d: 1, spots: [{ s: 1, f: 0 }, { s: 4, f: 2 }], ring: true, vel: 0.76 },
      { at: 1, d: 0.5, spots: [{ s: 5, f: 0 }], vel: 0.68 },
      { at: 1.5, d: 0.5, spots: [{ s: 5, f: 2 }], how: 'hammer', vel: 0.70 },
      { at: 2, d: 1, spots: [{ s: 5, f: 5 }], how: 'slide', vel: 0.76 },
      // Bar 2: G (flat-VII!)
      { at: 3, d: 1.5, spots: [{ s: 3, f: 0 }, { s: 5, f: 3 }], ring: true, vel: 0.80 },
      { at: 4.5, d: 0.5, spots: [{ s: 5, f: 2 }], how: 'pull', vel: 0.70 },
      { at: 5, d: 1, spots: [{ s: 5, f: 0 }], how: 'pull', vel: 0.72 },
      // Bar 3: D
      { at: 6, d: 1, spots: [{ s: 2, f: 0 }, { s: 4, f: 3 }], ring: true, vel: 0.76 },
      { at: 7, d: 0.5, spots: [{ s: 4, f: 2 }], how: 'pull', vel: 0.68 },
      { at: 7.5, d: 0.5, spots: [{ s: 3, f: 2 }], vel: 0.70 },
      { at: 8, d: 1, spots: [{ s: 3, f: 4 }], how: 'hammer', vel: 0.72 },
      // Bar 4: A
      { at: 9, d: 3, spots: [{ s: 1, f: 0 }, { s: 3, f: 2 }, { s: 4, f: 2 }], ring: true, vel: 0.78 },
    ],
  }),

  // 6. Blake Mills Lydian pedal inventiveness
  makeLick({
    id: 'lydian-meadow-pedal',
    title: 'Lydian Pedal Over One Bass',
    subtitle: 'Inventive upper-structure triads floating over an open A string',
    touchstone: 'Blake Mills · serene harmonic surprise',
    teaches: 'Let the open A string drone while a B-major triad (D#, F#, B) blooms in bar two — unexpected without ever sounding jazzy.',
    length: 'short',
    tempo: 68,
    chords: 'A | B/A | Dmaj7/A | A',
    style: 'open',
    busy: 1,
    where: 'middle',
    skills: ['Open strings', 'Modal color', 'Voice leading'],
    features: ['skill:open', 'skill:voice-leading', 'density:sparse', 'feel:serene', 'length:short', 'voice:guitar'],
    notes: [
      // Bar 1: A
      { at: 0, d: 3.5, spots: [{ s: 1, f: 0 }], ring: true, vel: 0.64 },
      { at: 0.5, d: 1.5, spots: [{ s: 3, f: 6 }], ring: true, vel: 0.72 },
      { at: 1.5, d: 1.5, spots: [{ s: 4, f: 5 }], ring: true, vel: 0.74 },
      { at: 2.5, d: 1.5, spots: [{ s: 5, f: 5 }], ring: true, vel: 0.78 },
      // Bar 2: B/A (Lydian #4 = D#4 on s4 f4, F#4 on s5 f2, B3 on s3 f4)
      { at: 4, d: 3.5, spots: [{ s: 1, f: 0 }], ring: true, vel: 0.62 },
      { at: 4.5, d: 1.5, spots: [{ s: 3, f: 4 }], ring: true, vel: 0.72 },
      { at: 5.5, d: 1.5, spots: [{ s: 4, f: 4 }], ring: true, vel: 0.76 },
      { at: 6.5, d: 1.5, spots: [{ s: 5, f: 2 }], ring: true, vel: 0.78 },
      // Bar 3: Dmaj7/A
      { at: 8, d: 3.5, spots: [{ s: 1, f: 0 }], ring: true, vel: 0.62 },
      { at: 8.5, d: 1.5, spots: [{ s: 2, f: 0 }], ring: true, vel: 0.68 },
      { at: 9.5, d: 1.5, spots: [{ s: 3, f: 2 }], ring: true, vel: 0.72 },
      { at: 10.5, d: 1.5, spots: [{ s: 4, f: 2 }, { s: 5, f: 2 }], ring: true, vel: 0.76 },
      // Bar 4: A resolve
      { at: 12, d: 3.5, spots: [{ s: 1, f: 0 }, { s: 3, f: 2 }, { s: 4, f: 2 }, { s: 5, f: 0 }], ring: true, vel: 0.74 },
    ],
  }),

  // 7. String-skip arpeggios through real changes
  makeLick({
    id: 'string-skip-arpeggio-flow',
    title: 'Wide Arpeggios Through Changes',
    subtitle: 'Nimble right-hand string skips that sound like a song, never a drill',
    touchstone: 'Finger dexterity · musical arpeggios',
    teaches: 'Jump cleanly over the silent string without rushing; notice each bar lands on the third of the incoming chord.',
    length: 'short',
    tempo: 84,
    chords: 'A | F#m7 | D | E',
    style: 'arpeggio',
    busy: 3,
    where: 'middle',
    skills: ['Arpeggios', 'String skips', 'Voice leading'],
    features: ['skill:arpeggio', 'skill:skip', 'density:flowing', 'feel:lively', 'length:short', 'voice:guitar'],
    notes: [
      // Bar 1: A (A2 - E3 - C#4 - A3 - E4 - C#4 - B3 - A3)
      { at: 0, d: 0.5, spots: [{ s: 1, f: 0 }], vel: 0.74 },
      { at: 0.5, d: 0.5, spots: [{ s: 3, f: 2 }], vel: 0.68 },
      { at: 1, d: 0.5, spots: [{ s: 4, f: 2 }], vel: 0.74 },
      { at: 1.5, d: 0.5, spots: [{ s: 2, f: 2 }], vel: 0.66 },
      { at: 2, d: 0.5, spots: [{ s: 5, f: 0 }], vel: 0.78 },
      { at: 2.5, d: 0.5, spots: [{ s: 3, f: 6 }], vel: 0.70 },
      { at: 3, d: 0.5, spots: [{ s: 5, f: 5 }], vel: 0.76 },
      { at: 3.5, d: 0.5, spots: [{ s: 4, f: 5 }], vel: 0.70 },
      // Bar 2: F#m7 (F#2 - A3 - E4 - C#4 - A3 - F#3 - E3 - A3)
      { at: 4, d: 0.5, spots: [{ s: 0, f: 2 }], vel: 0.74 },
      { at: 4.5, d: 0.5, spots: [{ s: 3, f: 2 }], vel: 0.68 },
      { at: 5, d: 0.5, spots: [{ s: 5, f: 0 }], vel: 0.76 },
      { at: 5.5, d: 0.5, spots: [{ s: 4, f: 2 }], vel: 0.70 },
      { at: 6, d: 0.5, spots: [{ s: 2, f: 4 }], vel: 0.68 },
      { at: 6.5, d: 0.5, spots: [{ s: 4, f: 2 }], vel: 0.72 },
      { at: 7, d: 0.5, spots: [{ s: 3, f: 2 }], vel: 0.70 },
      { at: 7.5, d: 0.5, spots: [{ s: 5, f: 2 }], vel: 0.76 },
      // Bar 3: D (D3 - F#4 - A3 - D4 - F#4 - E4 - D4 - A3)
      { at: 8, d: 0.5, spots: [{ s: 2, f: 0 }], vel: 0.74 },
      { at: 8.5, d: 0.5, spots: [{ s: 5, f: 2 }], vel: 0.76 },
      { at: 9, d: 0.5, spots: [{ s: 3, f: 2 }], vel: 0.68 },
      { at: 9.5, d: 0.5, spots: [{ s: 4, f: 3 }], vel: 0.72 },
      { at: 10, d: 0.5, spots: [{ s: 5, f: 5 }], vel: 0.78 },
      { at: 10.5, d: 0.5, spots: [{ s: 3, f: 7 }], vel: 0.70 },
      { at: 11, d: 0.5, spots: [{ s: 5, f: 2 }], vel: 0.74 },
      { at: 11.5, d: 0.5, spots: [{ s: 4, f: 3 }], vel: 0.68 },
      // Bar 4: E (E2 - G#3 - E4 - B3 - G#4 - E4 -> ring)
      { at: 12, d: 0.5, spots: [{ s: 0, f: 0 }], vel: 0.76 },
      { at: 12.5, d: 0.5, spots: [{ s: 3, f: 1 }], vel: 0.70 },
      { at: 13, d: 0.5, spots: [{ s: 5, f: 0 }], vel: 0.74 },
      { at: 13.5, d: 0.5, spots: [{ s: 4, f: 0 }], vel: 0.68 },
      { at: 14, d: 2, spots: [{ s: 3, f: 4 }, { s: 5, f: 4 }], ring: true, vel: 0.78 },
    ],
  }),

  // 8. Appalachian Double-Stop Fiddle Tune on Guitar
  makeLick({
    id: 'appalachian-double-stop-fiddle',
    title: 'Appalachian Double-Stop Fiddle',
    subtitle: 'Old-time cross-tuned fiddle resonance playable in standard guitar tuning',
    touchstone: 'Old-time fiddle · flatpicking cross-pick',
    teaches: 'Keep the open A or E string droning lightly alongside the moving melody for true mountain fiddle lift.',
    length: 'short',
    defaultVoice: 'violin',
    tempo: 96,
    chords: 'A | G | D | A',
    style: 'fiddle',
    busy: 3,
    where: 'middle',
    skills: ['Fiddle on guitar', 'Double stops', 'Modal ear'],
    features: ['skill:fiddle', 'skill:double-stops', 'density:flowing', 'feel:lively', 'length:short', 'voice:fiddle'],
    notes: [
      // Bar 1: A
      { at: 0, d: 0.5, spots: [{ s: 3, f: 2 }, { s: 4, f: 5 }], vel: 0.76 },
      { at: 0.5, d: 0.5, spots: [{ s: 5, f: 0 }], vel: 0.68 },
      { at: 1, d: 0.5, spots: [{ s: 5, f: 2 }], how: 'hammer', vel: 0.74 },
      { at: 1.5, d: 0.5, spots: [{ s: 5, f: 0 }], how: 'pull', vel: 0.68 },
      { at: 2, d: 0.5, spots: [{ s: 4, f: 2 }, { s: 5, f: 0 }], vel: 0.76 },
      { at: 2.5, d: 0.5, spots: [{ s: 4, f: 3 }], how: 'hammer', vel: 0.72 },
      { at: 3, d: 0.5, spots: [{ s: 4, f: 5 }], how: 'slide', vel: 0.76 },
      { at: 3.5, d: 0.5, spots: [{ s: 5, f: 0 }], vel: 0.70 },
      // Bar 2: G
      { at: 4, d: 1, spots: [{ s: 3, f: 0 }, { s: 5, f: 3 }], vel: 0.80 },
      { at: 5, d: 0.5, spots: [{ s: 5, f: 2 }], how: 'pull', vel: 0.72 },
      { at: 5.5, d: 0.5, spots: [{ s: 5, f: 0 }], how: 'pull', vel: 0.70 },
      { at: 6, d: 0.5, spots: [{ s: 4, f: 3 }], vel: 0.74 },
      { at: 6.5, d: 0.5, spots: [{ s: 4, f: 0 }], how: 'pull', vel: 0.68 },
      { at: 7, d: 1, spots: [{ s: 3, f: 0 }, { s: 4, f: 3 }], vel: 0.74 },
      // Bar 3: D
      { at: 8, d: 0.5, spots: [{ s: 2, f: 0 }, { s: 4, f: 3 }], vel: 0.76 },
      { at: 8.5, d: 0.5, spots: [{ s: 5, f: 2 }], vel: 0.74 },
      { at: 9, d: 0.5, spots: [{ s: 5, f: 0 }], how: 'pull', vel: 0.68 },
      { at: 9.5, d: 0.5, spots: [{ s: 4, f: 3 }], vel: 0.72 },
      { at: 10, d: 1, spots: [{ s: 3, f: 2 }, { s: 5, f: 2 }], vel: 0.78 },
      { at: 11, d: 0.5, spots: [{ s: 4, f: 2 }], vel: 0.70 },
      { at: 11.5, d: 0.5, spots: [{ s: 3, f: 2 }], vel: 0.68 },
      // Bar 4: A
      { at: 12, d: 1, spots: [{ s: 3, f: 2 }, { s: 4, f: 2 }], vel: 0.78 },
      { at: 13, d: 0.5, spots: [{ s: 3, f: 4 }], how: 'hammer', vel: 0.72 },
      { at: 13.5, d: 0.5, spots: [{ s: 4, f: 2 }], vel: 0.74 },
      { at: 14, d: 2, spots: [{ s: 3, f: 2 }, { s: 5, f: 0 }], ring: true, vel: 0.80 },
    ],
  }),

  // 9. Quiet Minor Lift (Relative minor lyrical voice leading)
  makeLick({
    id: 'quiet-minor-lift',
    title: 'Quiet Minor Lift',
    subtitle: 'Vocal wide intervals and warm slides over a gentle minor progression',
    touchstone: 'Lyrical folk-blues · Mark Knopfler',
    teaches: 'Let wide 5th and 6th leaps breathe like a singer instead of filling every beat with scale steps.',
    length: 'short',
    key: KEY_FSM,
    tempo: 72,
    chords: 'F#m | D | A | E',
    style: 'melody',
    busy: 1,
    where: 'middle',
    skills: ['Voice leading', 'Slides', 'Space'],
    features: ['skill:melody', 'skill:voice-leading', 'density:sparse', 'feel:serene', 'length:short', 'voice:guitar'],
    notes: [
      // Bar 1: F#m
      { at: 0, d: 1.5, spots: [{ s: 3, f: 2 }], vel: 0.74 },
      { at: 1.5, d: 0.5, spots: [{ s: 4, f: 2 }], vel: 0.70 },
      { at: 2, d: 1.5, spots: [{ s: 5, f: 2 }], vel: 0.78 },
      { at: 3.5, d: 0.5, spots: [{ s: 5, f: 0 }], how: 'pull', vel: 0.68 },
      // Bar 2: D
      { at: 4, d: 2, spots: [{ s: 4, f: 3 }], vel: 0.76 },
      { at: 6, d: 1, spots: [{ s: 4, f: 7 }], how: 'slide', vel: 0.78 },
      { at: 7, d: 1, spots: [{ s: 4, f: 5 }], how: 'slide', vel: 0.72 },
      // Bar 3: A
      { at: 8, d: 1.5, spots: [{ s: 3, f: 6 }, { s: 4, f: 5 }], vel: 0.76 },
      { at: 9.5, d: 0.5, spots: [{ s: 3, f: 4 }], vel: 0.68 },
      { at: 10, d: 2, spots: [{ s: 3, f: 2 }, { s: 4, f: 2 }], vel: 0.74 },
      // Bar 4: E
      { at: 12, d: 1, spots: [{ s: 3, f: 1 }], vel: 0.72 },
      { at: 13, d: 1, spots: [{ s: 3, f: 4 }], how: 'slide', vel: 0.74 },
      { at: 14, d: 2, spots: [{ s: 4, f: 5 }, { s: 5, f: 4 }], ring: true, vel: 0.76 },
    ],
  }),

  // 10. Full 8-bar acoustic solo worth learning
  makeLick({
    id: 'slow-four-chord-story-solo',
    title: 'Slow Four-Chord Story (8-Bar Solo)',
    subtitle: 'A complete, unhurried acoustic solo: statement, sixths answer, open lift, quiet cadence',
    touchstone: 'Blake Mills · Mark Knopfler · complete solo',
    teaches: 'Shape an eight-bar arc: keep bars 1–2 low and spare, rise into singing sixths in bars 5–6, then settle home.',
    length: 'solo',
    tempo: 74,
    chords: 'A | E | F#m | D | A | E | D,E | A',
    style: 'mix',
    busy: 2,
    where: 'middle',
    skills: ['Full solo', 'Sixths', 'Thirds', 'Open strings', 'Voice leading'],
    features: ['skill:sixths', 'skill:thirds', 'skill:melody', 'skill:open', 'density:medium', 'feel:serene', 'length:solo', 'voice:guitar'],
    notes: [
      // Bar 1: A — quiet low statement
      { at: 0, d: 1, spots: [{ s: 2, f: 2 }], vel: 0.70 },
      { at: 1, d: 0.5, spots: [{ s: 3, f: 2 }], vel: 0.72 },
      { at: 1.5, d: 1.5, spots: [{ s: 4, f: 2 }], vel: 0.76 },
      { at: 3, d: 1, spots: [{ s: 4, f: 0 }], how: 'pull', vel: 0.68 },
      // Bar 2: E — serene answer
      { at: 4, d: 1.5, spots: [{ s: 3, f: 1 }, { s: 4, f: 0 }], ring: true, vel: 0.74 },
      { at: 5.5, d: 0.5, spots: [{ s: 3, f: 2 }], how: 'hammer', vel: 0.68 },
      { at: 6, d: 2, spots: [{ s: 3, f: 4 }], how: 'slide', vel: 0.74 },
      // Bar 3: F#m — cascading open string
      { at: 8, d: 1, spots: [{ s: 3, f: 2 }, { s: 5, f: 0 }], ring: true, vel: 0.76 },
      { at: 9, d: 0.5, spots: [{ s: 4, f: 2 }], vel: 0.70 },
      { at: 9.5, d: 0.5, spots: [{ s: 4, f: 0 }], how: 'pull', vel: 0.66 },
      { at: 10, d: 1, spots: [{ s: 3, f: 2 }], vel: 0.70 },
      { at: 11, d: 1, spots: [{ s: 4, f: 2 }], vel: 0.72 },
      // Bar 4: D — warm thirds lift
      { at: 12, d: 1.5, spots: [{ s: 3, f: 2 }, { s: 4, f: 3 }], vel: 0.76 },
      { at: 13.5, d: 0.5, spots: [{ s: 5, f: 2 }], vel: 0.74 },
      { at: 14, d: 1, spots: [{ s: 5, f: 0 }], how: 'pull', vel: 0.68 },
      { at: 15, d: 1, spots: [{ s: 4, f: 5 }], how: 'slide', vel: 0.74 },
      // Bar 5: A — high singing sixths climax!
      { at: 16, d: 1.5, spots: [{ s: 3, f: 6 }, { s: 5, f: 5 }], vel: 0.80 },
      { at: 17.5, d: 0.5, spots: [{ s: 5, f: 7 }], how: 'hammer', vel: 0.74 },
      { at: 18, d: 1, spots: [{ s: 3, f: 9 }, { s: 5, f: 9 }], how: 'slide', vel: 0.82 },
      { at: 19, d: 1, spots: [{ s: 3, f: 6 }, { s: 5, f: 5 }], how: 'slide', vel: 0.74 },
      // Bar 6: E — lyrical descent in sixths
      { at: 20, d: 1.5, spots: [{ s: 3, f: 4 }, { s: 5, f: 4 }], vel: 0.78 },
      { at: 21.5, d: 0.5, spots: [{ s: 4, f: 5 }], vel: 0.70 },
      { at: 22, d: 1, spots: [{ s: 3, f: 4 }, { s: 4, f: 5 }], vel: 0.72 },
      { at: 23, d: 1, spots: [{ s: 4, f: 7 }], how: 'slide', vel: 0.74 },
      // Bar 7: D, E — two-chord turn home
      { at: 24, d: 1, spots: [{ s: 3, f: 7 }, { s: 5, f: 5 }], vel: 0.76 },
      { at: 25, d: 1, spots: [{ s: 3, f: 6 }, { s: 5, f: 5 }], vel: 0.72 },
      { at: 26, d: 1, spots: [{ s: 3, f: 4 }, { s: 5, f: 4 }], vel: 0.76 },
      { at: 27, d: 1, spots: [{ s: 4, f: 5 }], vel: 0.70 },
      // Bar 8: A — peaceful open resolution
      { at: 28, d: 4, spots: [{ s: 1, f: 0 }, { s: 3, f: 2 }, { s: 4, f: 2 }, { s: 5, f: 0 }], ring: true, vel: 0.74 },
    ],
  }),

  // 11. High-speed chromatic connector builder (separate speed group!)
  makeLick({
    id: 'chromatic-speed-connector',
    title: 'Clean Chromatic Connector (Speed)',
    subtitle: 'Four-note chromatic enclosures that lock into chord tones at tempo',
    touchstone: 'High-speed bluegrass / flatpicking clarity',
    teaches: 'Start slow with light, even pick strokes; every chromatic run resolves right onto the third of the next chord.',
    length: 'short',
    tempo: 108,
    chords: 'A | D | E | A',
    style: 'chromatic',
    busy: 3,
    where: 'middle',
    skills: ['Chromatic speed', 'Alternate picking', 'Approach notes'],
    features: ['skill:chromatic', 'skill:approach', 'density:flowing', 'feel:speed', 'length:short', 'voice:guitar'],
    notes: [
      // Bar 1: A -> chromatic walk into F# on D
      { at: 0, d: 0.5, spots: [{ s: 3, f: 6 }], vel: 0.76 },
      { at: 0.5, d: 0.5, spots: [{ s: 4, f: 5 }], vel: 0.70 },
      { at: 1, d: 0.5, spots: [{ s: 5, f: 5 }], vel: 0.74 },
      { at: 1.5, d: 0.5, spots: [{ s: 4, f: 5 }], vel: 0.68 },
      { at: 2, d: 0.5, spots: [{ s: 4, f: 4 }], vel: 0.70 },
      { at: 2.5, d: 0.5, spots: [{ s: 4, f: 5 }], vel: 0.72 },
      { at: 3, d: 0.5, spots: [{ s: 4, f: 6 }], vel: 0.74 },
      { at: 3.5, d: 0.5, spots: [{ s: 4, f: 8 }], vel: 0.72 },
      // Bar 2: D — lands on F#4 (s4 f7), chromatic run down toward G# on E
      { at: 4, d: 0.5, spots: [{ s: 4, f: 7 }], vel: 0.80 },
      { at: 4.5, d: 0.5, spots: [{ s: 5, f: 5 }], vel: 0.72 },
      { at: 5, d: 0.5, spots: [{ s: 4, f: 7 }], vel: 0.70 },
      { at: 5.5, d: 0.5, spots: [{ s: 3, f: 7 }], vel: 0.72 },
      { at: 6, d: 0.5, spots: [{ s: 3, f: 6 }], vel: 0.70 },
      { at: 6.5, d: 0.5, spots: [{ s: 3, f: 5 }], vel: 0.70 },
      { at: 7, d: 0.5, spots: [{ s: 3, f: 4 }], vel: 0.72 },
      { at: 7.5, d: 0.5, spots: [{ s: 3, f: 2 }], vel: 0.70 },
      // Bar 3: E — lands on G#3 (s3 f1), climbs chromatically into C#4 on A
      { at: 8, d: 0.5, spots: [{ s: 3, f: 1 }], vel: 0.80 },
      { at: 8.5, d: 0.5, spots: [{ s: 4, f: 0 }], vel: 0.72 },
      { at: 9, d: 0.5, spots: [{ s: 4, f: 2 }], vel: 0.74 },
      { at: 9.5, d: 0.5, spots: [{ s: 4, f: 3 }], vel: 0.70 },
      { at: 10, d: 0.5, spots: [{ s: 4, f: 4 }], vel: 0.72 },
      { at: 10.5, d: 0.5, spots: [{ s: 4, f: 5 }], vel: 0.76 },
      { at: 11, d: 0.5, spots: [{ s: 3, f: 4 }], vel: 0.70 },
      { at: 11.5, d: 0.5, spots: [{ s: 3, f: 5 }], vel: 0.74 },
      // Bar 4: A — resolves cleanly to C#4 + A4
      { at: 12, d: 1, spots: [{ s: 3, f: 6 }], vel: 0.80 },
      { at: 13, d: 1, spots: [{ s: 4, f: 5 }], vel: 0.74 },
      { at: 14, d: 2, spots: [{ s: 3, f: 6 }, { s: 5, f: 5 }], ring: true, vel: 0.78 },
    ],
  }),
];

// Original two-bar player studies. Spots are string/fret pairs, low E = 0.
function study(id:string,title:string,style:Lick['wish']['style'],tempo:number,teaches:string,
  skills:string[], sequence:[number,number,number,number,number?,number?][]) {
  return makeLick({id,title,style,tempo,teaches,subtitle:teaches,touchstone:'Player studies',
    length:'short',chords:'A D | E A',busy:2,where:'middle',skills,
    features:skills.map(s=>'skill:'+s),notes:sequence.map(([at,d,s,f,s2,f2],i)=>({
      at,d,spots:s2===undefined?[{s,f}]:[{s,f},{s:s2,f:f2!}],
      vel:[.78,.54,.65,.72,.59][i%5],offsetMs:[0,7,-3,11,5][i%5],
      ring:s2!==undefined || f===0,
    }))});
}
STARTER_REPERTOIRE.push(
  study('switchback','Switchback','arpeggio',94,'Bring out the highest note of each roll. Keep the return stroke light.',
    ['crosspicking','arpeggio','skip'],[
      [0,.5,2,7],[.5,.5,4,5],[1,.5,3,6],[1.5,.5,5,5],[2,.5,4,7],[2.5,.5,3,7],[3,.8,5,5],
      [4,.5,2,6],[4.5,.5,4,5],[5,.5,3,4],[5.5,.5,5,4],[6,1,5,5],[7,.8,4,5]]),
  study('side-light','Side Light','open',72,'Let the high E hang over D. Release it just before the bass changes.',
    ['open','voice-leading'],[
      [0,1.5,4,2,5,0],[1.5,.5,3,2],[2,1,4,3,5,0],[3,.7,3,2],[4,1.25,3,1,4,0],
      [5.5,.5,4,3],[6,1.75,4,2,5,0]]),
  study('fence-line','Fence Line','fiddle',88,'Lean into the paired strings, then let a quick pickup carry you across the bar.',
    ['fiddle','double-stops'],[
      [.5,.5,4,5],[1,.75,4,5,5,5],[1.75,.25,4,7],[2,1,3,7,4,7],[3.5,.25,4,5],[3.75,.25,4,7],
      [4,1,4,5,5,4],[5,.5,3,4],[5.5,.5,4,5],[6,1.75,3,6,5,5]]),
  study('second-letter','Second Letter','thirds',78,'Answer the thumb with a soft pinch. Wait a beat before the reply.',
    ['fingerstyle','thirds'],[
      [0,.6,2,7],[.75,.75,3,6,4,5],[1.5,.5,4,7],[2,1,3,7,4,7],
      [4,.5,2,6],[4.75,.75,3,4,4,5],[5.5,.4,5,4],[6,1.5,4,5,5,5]]),
  study('still-point','Still Point','steel',70,'Keep the high A still as C♯ moves up to D. Let the voices settle together.',
    ['voice-leading','double-stops'],[
      [0,1.5,3,6,5,5],[2,1.5,3,7,5,5],[3.5,.5,4,7],[4,1.5,4,5,5,4],[5.5,.5,3,4],[6,1.75,3,6,5,5]]),
);

// Keep the signature opening card. Surface fresh studies before older ties.
STARTER_REPERTOIRE.splice(1,0,...editions.flat(1).flatMap(p=>p.studies.map(s=>makeLick({
  id:s.id,title:s.title,style:s.style,tempo:s.tempo,teaches:s.cue,subtitle:p.cue,
  touchstone:p.name,length:'short',chords:s.chords??'A D | E A',busy:2,where:'middle',
  skills:s.skills,features:s.skills.map(k=>'skill:'+k),
  notes:s.attacks.map(([at,string,f,s2,f2],i)=>{
    const bass=s.skills.includes('alternating-bass') && string<=2;
    const short=s.id==='anger-chop' && s2!==undefined;
    const room=(s.attacks[i+1]?.[0]??7.95)-at;
    return {at,spots:s2===undefined?[{s:string,f}]:[{s:string,f},{s:s2,f:f2!}],
      d:Math.min(room,short?.18:bass && s2===undefined?.32:s.style==='open'?1.85:1.25),
      ring:!short && (s.style==='open'||(s.skills.includes('fingerstyle') && string>=3)),
      vel:short?.56:bass?.62:at%2===0?.8:[.7,.58,.73,.65][i%4],
      offsetMs:at%2===0?0:[6,-4,9,3][i%4]};
  })
}))));

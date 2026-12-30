import { describe, expect, it } from 'vitest';
import { STARTER_REPERTOIRE } from '../src/core/repertoire';
import {
  createProgress,
  isFullyMastered,
  rankDiscoverFeed,
  recordPracticeRep,
  updateTasteWeights,
} from '../src/core/taste';
import { chordTones, chordName, guessKey, nashville, parseChord, pitch, readChords } from '../src/core/theory';
import { ACOUSTIC_MAX_FRET, interpretPlainRequest, transposeLickToTonic, writeBars } from '../src/core/writer';

describe('Theory & Nashville numbers', () => {
  it('parses chords, slash chords, and Nashville numbers', () => {
    const keyA = { tonic: 9, minor: false };
    const parsed = readChords('A | E/G# | F#m7 | Dadd9', keyA);
    expect(parsed.bad).toEqual([]);
    expect(parsed.bars).toHaveLength(4);
    expect(chordName(parsed.bars[1][0], keyA)).toBe('E/G#');
    expect(nashville(parsed.bars[1][0], keyA)).toBe('5/7');
    expect(nashville(parsed.bars[2][0], keyA)).toBe('6m⁷');

    const nums = readChords('1 5 6m 4', keyA);
    expect(nums.bad).toEqual([]);
    expect(chordName(nums.bars[0][0], keyA)).toBe('A');
    expect(chordName(nums.bars[2][0], keyA)).toBe('F#m');
  });

  it('guesses major and minor keys accurately', () => {
    const gSong = readChords('G D Em C', { tonic: 7, minor: false }).bars;
    expect(guessKey(gSong)).toEqual({ tonic: 7, minor: false });
    expect(parseChord('Dmaj7/A')?.bass).toBe(9);
  });
});

describe('Starter repertoire acoustic playability & 12-key transposition', () => {
  it('every curated lick fits comfortably on acoustic guitar (0..12, zero bends, <=4 fret span)', () => {
    for (const lick of STARTER_REPERTOIRE) {
      expect(lick.wish.acoustic).toBe(true);
      const notes = lick.bars.flatMap((b) => b.notes);
      expect(notes.length).toBeGreaterThan(5);
      for (const n of notes) {
        expect(n.bend ?? 0).toBe(0);
        for (const sp of n.spots) {
          expect(sp.s).toBeGreaterThanOrEqual(0);
          expect(sp.s).toBeLessThanOrEqual(5);
          expect(sp.f).toBeGreaterThanOrEqual(0);
          expect(sp.f).toBeLessThanOrEqual(ACOUSTIC_MAX_FRET);
        }
        const fretted = n.spots.filter((p) => p.f > 0).map((p) => p.f);
        if (fretted.length > 1) {
          expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(4);
        }
      }
    }
  });

  it('lands the opening run on chord tones on beats one and three in every key', () => {
    const run = STARTER_REPERTOIRE.find(l => l.id === 'late-turn')!;
    for (let tonic = 0; tonic < 12; tonic++) {
      const moved = transposeLickToTonic(run, tonic);
      const notes = moved.bars.flatMap(b => b.notes);
      expect(notes).toHaveLength(30);
      for (let beat = 0; beat < 16; beat += 2) {
        const bar = moved.chords[Math.floor(beat / 4)];
        const chord = bar[beat % 4 ? bar.length - 1 : 0];
        const note = notes.find(n => n.at === beat)!;
        expect(chordTones(chord)).toContain(pitch(note.spots[0]) % 12);
      }
    }
  });

  it('transposes every lick cleanly across all 12 keys while preserving acoustic bounds', () => {
    for (const sample of STARTER_REPERTOIRE) for (let tonic = 0; tonic < 12; tonic++) {
      const moved = transposeLickToTonic(sample, tonic);
      expect(moved.key.tonic).toBe(tonic);
      for (const n of moved.bars.flatMap((b) => b.notes)) {
        for (const sp of n.spots) {
          expect(sp.f).toBeGreaterThanOrEqual(0);
          expect(sp.f).toBeLessThanOrEqual(ACOUSTIC_MAX_FRET);
        }
      }
    }
  });
});

describe('Line writer & plain-English interpreter', () => {
  it('writes playable acoustic lines across styles without bends', () => {
    const keyG = { tonic: 7, minor: false };
    const chords = readChords('G D Em C', keyG).bars;
    for (const style of ['sixths', 'thirds', 'steel', 'open', 'fiddle', 'arpeggio', 'chromatic'] as const) {
      const bars = writeBars(
        chords,
        keyG,
        4,
        { style, busy: 2, where: 'middle', acoustic: true, room: false },
        chords.map((_, i) => ({ seed: 100 + i * 17, notes: [] })),
      );
      const notes = bars.flatMap((b) => b.notes);
      expect(notes.length).toBeGreaterThan(3);
      for (const n of notes) {
        expect(n.bend ?? 0).toBe(0);
        for (const sp of n.spots) {
          expect(sp.f).toBeGreaterThanOrEqual(0);
          expect(sp.f).toBeLessThanOrEqual(ACOUSTIC_MAX_FRET);
          expect(pitch(sp)).toBeGreaterThanOrEqual(40);
        }
      }
    }
  });

  it('keeps written changes local and transposes auto titles with the displayed line', () => {
    const home = { tonic: 9, minor: false };
    const idea = interpretPlainRequest('sparse thirds', home, 'G D Em C').lick!;
    const shown = transposeLickToTonic(idea, home.tonic);
    expect(shown.title).toBe('Melodic Thirds over A E F#m D');
    expect(idea.title).toBe('Melodic Thirds over G D Em C');
    expect(idea.key.tonic).toBe(7);
    expect(home.tonic).toBe(9);
    const imported = { ...idea, id: 'line-example', title: 'Notes over G D Em C' };
    expect(transposeLickToTonic(imported, home.tonic).title).toBe(imported.title);
    const inC = { tonic: 0, minor: false };
    expect(interpretPlainRequest('thirds over 1 5 6m 4', inC).lick?.key).toEqual(inC);
    expect(interpretPlainRequest('thirds', inC).lick?.chords[0][0].root).toBe(0);
  });

  it('interprets natural-language musical requests and practice routines', () => {
    const lineReq = interpretPlainRequest('something sparse in thirds over G D Em C', { tonic: 9, minor: false });
    expect(lineReq.kind).toBe('lick');
    expect(lineReq.lick?.wish.style).toBe('thirds');
    expect(lineReq.lick?.wish.busy).toBe(1);
    expect(lineReq.lick?.key.tonic).toBe(7); // G

    const routineReq = interpretPlainRequest('20 minute routine: ear first then sixths in three keys', {
      tonic: 9,
      minor: false,
    });
    expect(routineReq.kind).toBe('routine');
    expect(routineReq.routine?.steps.length).toBeGreaterThanOrEqual(3);
  });
});

describe('Taste learner & 3-key mastery progression', () => {
  it('leaves uncertain lines unrated and never recycles a finished filter', () => {
    const line = STARTER_REPERTOIRE[0];
    const swipes = [{id: line.id, at: 1, features: line.features, verdict: 'later' as const, listenedSec: 2}];
    const weights = { 'skill:run': 2 };
    expect(updateTasteWeights(weights, line.features, 'later', 2)).toEqual(weights);
    expect(rankDiscoverFeed([line], weights, swipes, 'runs')).toHaveLength(0);
    expect(rankDiscoverFeed([line], weights, swipes, 'later')).toHaveLength(1);
    expect(rankDiscoverFeed([line], weights, [], 'speed')).toHaveLength(0);
  });

  it('learns from likes and passes and promotes matching licks', () => {
    let weights: Record<string, number> = {};
    const fiddle = STARTER_REPERTOIRE.find((l) => l.id === 'high-lonesome-fiddle-line')!;
    const chromatic = STARTER_REPERTOIRE.find((l) => l.id === 'chromatic-speed-connector')!;

    weights = updateTasteWeights(weights, fiddle.features, 'favourite', 14);
    weights = updateTasteWeights(weights, chromatic.features, 'pass', 8);

    const ranked = rankDiscoverFeed(STARTER_REPERTOIRE, weights, [], 'for-you');
    const idxFiddle = ranked.findIndex((x) => x.lick.id === fiddle.id);
    const idxChromatic = ranked.findIndex((x) => x.lick.id === chromatic.id);
    expect(idxFiddle).toBeLessThan(idxChromatic);
  });

  it('requires clean >=95% runs in all 3 keys before marking a lick learned', () => {
    let prog = createProgress('test-lick');
    // The first four passes raise 75% to 95%. They do not count as at-tempo playing.
    for (let i = 0; i < 4; i++) prog = recordPracticeRep(prog, 0, true).next;
    expect(prog.keys[0]).toMatchObject({tempoPct: 95, streak: 0, cleanAtTarget: false});
    for (let i = 0; i < 3; i++) {
      expect(prog.keys[0].cleanAtTarget).toBe(false);
      prog = recordPracticeRep(prog, 0, true).next;
    }
    expect(prog.keys[0].cleanAtTarget).toBe(true);
    expect(isFullyMastered(prog)).toBe(false);

    // Miss drops tempo
    const afterMiss = recordPracticeRep(prog, 5, false);
    expect(afterMiss.newTempoPct).toBeLessThan(75);
    prog = afterMiss.next;

    // Certify remaining two contrasting keys (+5 and -2)
    for (const shift of [5, -2]) {
      for (let i = 0; i < 3; i++) {
        prog = recordPracticeRep(prog, shift, true, 100).next;
      }
    }
    expect(isFullyMastered(prog)).toBe(true);
  });
});

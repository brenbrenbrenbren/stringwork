import { playingTouches } from '../src/audio/noises';
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { connectedStrokes } from '../src/audio/connected';
import { exportLine, importLine } from '../src/core/import';
import { PICKED_RUN, STARTER_REPERTOIRE } from '../src/core/repertoire';
import { transposeLickToTonic } from '../src/core/writer';
import { defaultPreferences, exportPrivateBackup, importPrivateBackup } from '../src/ui/store';

const notes = PICKED_RUN.bars.flatMap(b => b.notes);
const whole = (bpm: number) => connectedStrokes(notes, [0, 16], bpm);

describe('Connected nylon', () => {
  it('keeps all thirty Late Turn notes on just twenty-one picked attacks', () => {
    const part = whole(104);
    expect(part).toHaveLength(21);
    const moves = part.flatMap(s => s.moves ?? []);
    expect(moves.filter(m => m.how === 'pull')).toHaveLength(6);
    expect(moves.filter(m => m.how === 'hammer')).toHaveLength(1);
    expect(moves.filter(m => m.how === 'slide')).toHaveLength(2);
    expect(part[0]).toMatchObject({ start: 0, asset: 'picked/3-6', velocity: .766 });
    expect(part[2].asset).toBe('picked/4-7');
    expect(part[2].moves![0]).toMatchObject({ how: 'pull', frets: -2 });
    expect(part[3].start).toBeCloseTo(2 * 60 / 104 + .019);
    expect(part[3].start + part[3].moves![0].at).toBeCloseTo(2.75 * 60 / 104 + .019);
    expect(part[5].moves![0]).toMatchObject({ how: 'slide', frets: 1 });
    // Fret 7 → 6 → 4 → 6, measured from the same original take.
    expect(part[16].moves!.map(m => [m.how, m.frets])).toEqual([['pull', -1], ['pull', -3], ['slide', -1]]);
    const slow = whole(52);
    expect(slow[3].start).toBeCloseTo(2 * 60 / 52 + .019);
    expect(slow.map(n => n.asset)).toEqual(part.map(n => n.asset));
  });

  it('starts a loop on the ringing destination, without a pickup note or a new pick', () => {
    const first = connectedStrokes(notes, [0, 4], 104);
    expect(first.at(-1)?.moves).toBeUndefined();
    const second = connectedStrokes(notes, [4, 8], 52);
    expect(second).toHaveLength(6);
    expect(second[0]).toMatchObject({ asset: 'picked/3-6', start: .011, entry: { frets: 1 } });
    expect(second[0].entry!.offset).toBeGreaterThan(.5);
    expect(connectedStrokes(notes, [11.5, 16], 104)[0]).toMatchObject({
      asset: 'picked/3-7', entry: { frets: -3 }, moves: [{ how: 'slide', frets: -1 }],
    });
    const rest = [{ ...notes[7], d: .25 }, notes[8]];
    expect(connectedStrokes(rest, [0, 8], 104)[0].moves).toBeUndefined();
    const picked = connectedStrokes(rest, [4, 8], 104)[0];
    expect(picked.asset).toBe('picked/3-7');
    expect(picked.entry).toBeUndefined();
  });

  it('fades a picked string for a few tenths without cutting a neighbouring voice', () => {
    const [fixed, moving, repick] = connectedStrokes([
      { at: 0, d: 3, spots: [{s: 2, f: 7}] },
      { at: 0, d: 1, spots: [{s: 4, f: 7}] },
      { at: 1, d: 1, spots: [{s: 4, f: 5}], how: 'slide' },
      { at: 2, d: 1, spots: [{s: 4, f: 3}] },
    ], [0, 3], 90);
    expect(fixed.moves).toBeUndefined();
    expect(fixed.hold).toBeCloseTo(2);
    expect(moving.moves![0]).toMatchObject({ how: 'slide', frets: -2 });
    expect(moving.start + moving.hold).toBeCloseTo(repick.start);
    expect(moving.release).toBeGreaterThanOrEqual(.2);
    expect(moving.release).toBeLessThanOrEqual(.35);
    expect(repick.asset).toBe('picked/4-3');
  });

  it.each(['connected', 'picked', 'fingerstyle', 'electric'] as const)('links only valid gestures on %s', voice => {
    const chain = connectedStrokes([
      { at: 0, d: .5, spots: [{s: 4, f: 5}, {s: 5, f: 5}] },
      { at: .5, d: .5, spots: [{s: 4, f: 7}, {s: 5, f: 3}], how: 'hammer' },
      { at: 1, d: 1, spots: [{s: 4, f: 5}], how: 'pull' },
    ], [0, 2], 104, voice);
    expect(chain).toHaveLength(3);
    expect(chain[0].moves!.map(m => m.frets)).toEqual([2, 0]);
    expect(chain[1].moves).toBeUndefined();
    expect(chain[2].entry).toBeUndefined();
    expect(chain[1].release).toBeCloseTo(.27);
  });

  it('uses an existing recording for every written string in all twelve keys', () => {
    const assets = new Set<string>();
    for (const source of STARTER_REPERTOIRE) for (let key = 0; key < 12; key++) {
      const line = transposeLickToTonic(source, key);
      const beats = line.bars.length * line.beats;
      const events = line.bars.flatMap(b => b.notes);
      const strokes = connectedStrokes(events, [0, beats], 240);
      expect(strokes.reduce((total, s) => total + 1 + (s.moves?.length ?? 0), 0))
        .toBe(events.flatMap(n => n.spots).length);
      for (const stroke of strokes) {
        let last = 0;
        for (const move of stroke.moves ?? []) {
          expect(move.at).toBeGreaterThan(last);
          expect(move.at).toBeLessThan(stroke.hold);
          last = move.at;
        }
      }
      expect(strokes.every(n => n.start >= 0 && n.start < beats / 4 && n.hold > 0)).toBe(true);
      for (const stroke of strokes) assets.add(stroke.asset);
    }
    expect([...assets].filter(a => !existsSync('public/audio/' + a + '.mp3'))).toEqual([]);
    expect(existsSync('public/audio/connected-room.wav')).toBe(true);
  });

  it('keeps the exact phrasing through editable JSON and rejects unsafe offsets', () => {
    const data = exportLine(PICKED_RUN);
    const details = { ...PICKED_RUN, chords: 'A' };
    const imported = importLine(data, details);
    expect(connectedStrokes(imported.bars.flatMap(b => b.notes), [0, 16], 104)).toEqual(whole(104));
    const invalid = JSON.parse(data);
    invalid.notes[0].offsetMs = -61;
    expect(() => importLine(JSON.stringify(invalid), details)).toThrow(/timing offsets/);
  });

  it('migrates the previous default once and retains saved choices and practice data', () => {
    expect(defaultPreferences().sound.voice).toBe('connected');
    const old = { sound: { voice: 'picked' }, homeTonic: 7, progress: { run: { reps: 8 } } };
    const updated = importPrivateBackup(JSON.stringify(old));
    expect(updated.sound.voice).toBe('connected');
    expect(updated.homeTonic).toBe(7);
    expect(updated.progress).toEqual(old.progress);
    updated.sound.voice = 'picked';
    expect(importPrivateBackup(exportPrivateBackup(updated)).sound.voice).toBe('picked');
    old.sound.voice = 'electric';
    expect(importPrivateBackup(JSON.stringify(old)).sound.voice).toBe('electric');
  });
});

it('articulates string gestures without re-picking slurs or releasing a held fret',()=>{
  const part=whole(104);
  const actions=playingTouches(part,16*60/104,0);
  expect(actions.filter(t=>t.kind==='pick')).toHaveLength(21);
  expect(actions.filter(t=>t.kind==='shift').length).toBeGreaterThanOrEqual(2);
  const held=[0,1].map(at=>({at,d:1,spots:[{s:3,f:5}]}));
  const played=playingTouches(connectedStrokes(held,[0,2],60),2,0);
  expect(played.map(t=>t.kind)).toEqual(['pick','pick','lift']);
  const linked=connectedStrokes(notes,[4,8],104);
  expect(playingTouches(linked,4*60/104,0).some(t=>t.kind==='pick' && t.time<.04)).toBe(false);
  expect(defaultPreferences().sound.playingNoises).toBe(true);
});

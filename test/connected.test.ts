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
  it('plays Late Turn with the written attacks and two connected changes of position', () => {
    const part = whole(104);
    expect(part).toHaveLength(30);
    expect(part.filter(n => n.how === 'pull')).toHaveLength(6);
    expect(part.filter(n => n.how === 'hammer')).toHaveLength(1);
    expect(part.filter(n => n.slide).map(n => n.slide)).toEqual([1, 2]);
    expect(part[0]).toMatchObject({ start: 0, asset: 'picked/3-6', velocity: .766 });
    expect(part[3]).toMatchObject({ asset: 'fingerstyle/4-5', how: 'pull' });
    expect(part[4].start).toBeCloseTo(2 * 60 / 104 + .019);
    expect(part[4].start + part[4].hold).toBeCloseTo(part[5].start + .007 - .015);
    expect(part[7].slide).toBe(1);
    expect(part[8]).toMatchObject({ asset: 'fingerstyle/3-7', how: 'slide' });
    expect(part[24].slide).toBe(2);
    const slow = whole(52);
    expect(slow[4].start).toBeCloseTo(2 * 60 / 52 + .019);
    expect(slow.map(n => n.asset)).toEqual(part.map(n => n.asset));
  });

  it('picks a fresh attack at a loop boundary or after a rest', () => {
    const first = connectedStrokes(notes, [0, 4], 104);
    expect(first.at(-1)?.slide).toBeUndefined();
    const second = connectedStrokes(notes, [4, 8], 52);
    expect(second).toHaveLength(8);
    expect(second[0]).toMatchObject({ asset: 'picked/3-7', start: .013, how: undefined });
    const rest = connectedStrokes([{ ...notes[7], d: .25 }, notes[8]], [0, 8], 104);
    expect(rest[0].slide).toBeUndefined();
    expect(rest[1].asset).toBe('picked/3-7');
  });

  it('only slides the moving string of a double stop', () => {
    const [fixed, moving, arrival] = connectedStrokes([
      { at: 0, d: 2, spots: [{s: 2, f: 7}] },
      { at: 0, d: 1, spots: [{s: 4, f: 7}] },
      { at: 1, d: 1, spots: [{s: 4, f: 5}], how: 'slide' },
    ], [0, 2], 90);
    expect(fixed.slide).toBeUndefined();
    expect(moving.slide).toBe(-2);
    expect(arrival.asset).toBe('fingerstyle/4-5');
  });

  it('uses an existing recording for every written string in all twelve keys', () => {
    const assets = new Set<string>();
    for (const source of STARTER_REPERTOIRE) for (let key = 0; key < 12; key++) {
      const line = transposeLickToTonic(source, key);
      const beats = line.bars.length * line.beats;
      const events = line.bars.flatMap(b => b.notes);
      const strokes = connectedStrokes(events, [0, beats], 240);
      expect(strokes.length).toBe(events.flatMap(n => n.spots).length);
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

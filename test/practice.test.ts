import { describe, expect, it } from 'vitest';
import { writeMidi } from 'midi-file';
import { existsSync } from 'node:fs';
import { detectMelody, melodyText } from '../src/audio/transcribe';
import { fingerPosition, guitarAsset, tuningCents } from '../src/audio/samples';
import { nylonTuning } from '../src/audio/nylon-tuning';
import { hasHarmony, melodyBars, practicePass, type PracticeRun } from '../src/core/practice';
import { exportLine, importLine, importMidi } from '../src/core/import';
import { STARTER_REPERTOIRE } from '../src/core/repertoire';
import { OPEN, pitch, chordTones, spansOf, spanAt } from '../src/core/theory';
import { transposeLickToTonic, interpretPlainRequest } from '../src/core/writer';
import { createProgress, recordPracticeRep } from '../src/core/taste';
import { defaultPreferences, exportPrivateBackup, importPrivateBackup } from '../src/ui/store';

const base: PracticeRun = {start: 50, mode: 'lead', pieces: 1, ramp: true};
const details = {title: 'Fragment', key: {tonic:9, minor:false}, tempo:80, beats:4 as const, chords:'A E'};

describe('Melody before double stops', () => {
  it('combines simultaneous voices, keeps the highest pitch even on a lower string, and preserves pauses', () => {
    const source = [{seed: 5, notes: [
      {at: 0, d: 3, spots: [{s: 4, f: 8}, {s: 5, f: 0}], ring:true, vel:.7},
      {at: 0, d: 4, spots: [{s: 1, f: 0}]},
      {at: 1.5, d: .25, spots: [{s: 4, f: 6}], how: 'pull' as const},
      {at: 3, d: 1, spots: [{s: 5, f: 0}], how: 'hammer' as const},
    ]}];
    const original = structuredClone(source);
    expect(hasHarmony(source)).toBe(true);
    const top = melodyBars(source);
    expect(hasHarmony(top)).toBe(false);
    expect(top[0].notes.map(n => [n.at,n.d,n.spots[0].s,n.spots[0].f,n.how])).toEqual([
      [0,1.5,4,8,undefined],[1.5,.25,4,6,'pull'],[3,1,5,0,undefined],
    ]);
    expect(top[0].notes[0].vel).toBe(.7);
    expect(top[0].notes[0].ring).toBe(false);
    top[0].notes[0].spots[0].f = 0;
    expect(source).toEqual(original);
  });
  it('finds double stops stored independently by MIDI and pitch-name imports', () => {
    const part = importLine('E4+C#4:1 F#4+D4:1 R:1 A4:1', details);
    expect(hasHarmony(part.bars)).toBe(true);
    expect(melodyBars(part.bars)[0].notes.map(n => [n.at,pitch(n.spots[0])])).toEqual([[0,64],[1,66],[3,69]]);
    expect(hasHarmony(STARTER_REPERTOIRE[0].bars)).toBe(false);
  });
  it('keeps every onset and its original top fingering for all starter pieces in all keys', () => {
    for (const line of STARTER_REPERTOIRE) for (let tonic=0; tonic<12; tonic++) {
      const { bars } = transposeLickToTonic(line, tonic);
      const all = bars.flatMap(b=>b.notes);
      const solo = melodyBars(bars).flatMap(b=>b.notes);
      expect(solo.map(n=>n.at)).toEqual([...new Set(all.map(n=>n.at))].sort((a,b)=>a-b));
      for (const n of solo) {
        const shape = all.filter(event=>event.at===n.at).flatMap(event=>event.spots);
        expect(n.spots).toHaveLength(1);
        expect(shape).toContainEqual(n.spots[0]);
        expect(pitch(n.spots[0])).toBe(Math.max(...shape.map(pitch)));
      }
    }
  });
});

describe('Private device transfers', () => {
  it('preserves taste and practice while leaving studio access on the original device', () => {
    const prefs = defaultPreferences();
    prefs.tasteWeights = { 'skill:run': 2.3 };
    prefs.progress['late-turn'] = createProgress('late-turn', 'favourite');
    prefs.sound.studioEndpoint = 'http://studio.invalid';
    prefs.sound.studioToken = 'test-placeholder';
    const backup = exportPrivateBackup(prefs);
    expect(backup).not.toContain('studio.invalid');
    expect(backup).not.toContain('test-placeholder');
    expect(prefs.sound.studioToken).toBe('test-placeholder');
    const restored = importPrivateBackup(backup);
    expect(restored.tasteWeights).toEqual(prefs.tasteWeights);
    expect(restored.progress).toEqual(prefs.progress);
    expect(importPrivateBackup(JSON.stringify(prefs)).sound.studioEndpoint).toBe('');
  });
});

describe('Playing a line', () => {
  it('calibrates the recording on each string independently of pitch, key and tempo', () => {
    for (const rows of Object.values(nylonTuning)) {
      expect(rows).toHaveLength(6);
      for (const row of rows) {
        expect(row).toHaveLength(18);
        expect(row.every(c => Number.isInteger(c) && Math.abs(c) <= 35)).toBe(true);
      }
    }
    // E4 on the B string and open high E, then F#4 in the same two positions.
    expect([5,7].map(f => tuningCents('picked/4-' + f))).toEqual([18,22]);
    expect([0,2].map(f => tuningCents('picked/5-' + f))).toEqual([3,6]);
    expect(tuningCents('fingerstyle/4-5')).toBe(20);
    expect(tuningCents('electric/64-p-1')).toBe(0);
    expect(tuningCents()).toBe(0);
  });
  it('ramps one step at a time and stays at the written tempo', () => {
    expect([0,1,2,9,10,11,100].map(i => practicePass(base, i)?.speed)).toEqual([50,55,60,95,100,100,100]);
    expect(practicePass({...base, ramp:false, start:112}, 15)?.speed).toBe(112);
    expect(practicePass({...base, start:98}, 1)?.speed).toBe(100);
    expect(recordPracticeRep(createProgress('line'), 0, false, 47).newTempoPct).toBe(41);
  });
  it('gives the player the same BPM, resets for each new piece and finishes', () => {
    const run = {...base, mode:'turns' as const, pieces:2};
    const passes = Array.from({length:12},(_,i) => practicePass(run,i)!);
    expect(passes.map(x => x.speed)).toEqual([50,50,55,55,60,60,50,50,55,55,60,60]);
    expect(passes[5]).toEqual({index:0, rep:3, speed:60, response:true});
    expect(passes[6]).toEqual({index:1, rep:1, speed:50, response:false});
    expect(practicePass(run,12)).toBeNull();
  });
  it('matches each physical string rather than substituting a nearby pitch', () => {
    for (let s = 0; s < 6; s++) for (let f = 0; f <= 17; f++) {
      expect(fingerPosition(OPEN[s] + f, s)).toEqual({s,f});
      for (const voice of ['fingerstyle','picked'] as const) {
        const asset = guitarAsset(voice, {s, f}, .8, 0);
        expect(asset).toBe(voice + '/' + s + '-' + f);
        expect(existsSync('public/audio/' + asset + '.mp3')).toBe(true);
      }
    }
    expect(fingerPosition(64,4)).toEqual({s:4,f:5});
    expect(fingerPosition(64,-1)).toEqual({s:5,f:0});
  });
  it('has two alternating attacks at each dynamic for every electric guitar pitch', () => {
    for (let midi = 40; midi <= 81; midi++) {
      const spot = fingerPosition(midi, -1);
      const assets = [.58, .76].flatMap(v => [0,1].map(t => guitarAsset('electric', spot, v, t)));
      expect(new Set(assets).size).toBe(4);
      for (const asset of assets) expect(existsSync('public/audio/' + asset + '.mp3')).toBe(true);
      expect(guitarAsset('electric', spot, .58, 2)).toBe(assets[0]);
    }
  });
  it('honors a specified tempo for a reel or a sparse hymn-like idea', () => {
    const reel = interpretPlainRequest('a reel over A D E at 112 bpm',details.key).lick!;
    expect(reel).toMatchObject({tempo:112,wish:{style:'fiddle'}});
    expect(reel.chords.map(bar => bar[0].root)).toEqual([9,2,4]);
    expect(interpretPlainRequest('a hymn over A D E',details.key).lick?.wish).toMatchObject({style:'melody',busy:1});
  });
});

describe('Bring a line', () => {
  it('respects accidentals across the octave boundary', () => {
    const line = importLine('B#3 Cb4 b3', details);
    expect(line.bars[0].notes.map(n => pitch(n.spots[0]))).toEqual([60,59,59]);
  });
  it('respects timing, double stops, bar divisions and exact chord tones through all twelve keys', () => {
    const line = importLine('C#4+A4:1.5 R:0.5 E4:2 | B3 E4 G#4:2', details);
    expect(line.bars[0].notes.map(n => n.at)).toEqual([0,0,2]);
    for(let t=0;t<12;t++) {
      const l = transposeLickToTonic(line,t);
      const spans = spansOf(l.chords,l.beats);
      for (const n of l.bars.flatMap(b => b.notes)) for (const spot of n.spots) {
        expect(spot.f).toBeGreaterThanOrEqual(0);
        expect(spot.f).toBeLessThanOrEqual(12);
        if(n.at % 2 === 0) expect(chordTones(spanAt(spans,n.at).chord)).toContain(pitch(spot)%12);
      }
    }
  });
  it('reads aligned six-string tab and slurs without guessing a replacement line', () => {
    const tab = ['e|5h7p5---|','B|--------|','G|6-------|','D|--------|','A|0-------|','E|--------|'].join('\n');
    const notes = importLine(tab,details).bars[0].notes;
    expect(notes[3]).toMatchObject({at:1,how:'hammer',spots:[{s:5,f:7}]});
    expect(notes[4]).toMatchObject({at:2,how:'pull'});
    expect(() => importLine(tab.replace('5h7','5h17'),details)).toThrow(/Align/);
    expect(() => importLine(tab.replace('5h7p','15--'),details)).toThrow(/frets/);
  });
  it('round trips just the music, rejects bad string positions and excessive stretches', () => {
    const l = STARTER_REPERTOIRE[0];
    const source = exportLine(l);
    const copy = importLine(source, details);
    expect(copy.chords).toEqual(l.chords);
    expect(copy.bars.flatMap(b=>b.notes).map(n=>[n.at,n.spots,n.how,n.d])).toEqual(l.bars.flatMap(b=>b.notes).map(n=>[n.at,n.spots,n.how,n.d]));
    for (const spots of [[{s:0,f:2},{s:1,f:11}], [{s:1,f:5},{s:1,f:7}], [{s:6,f:2}]]) {
      expect(() => importLine(JSON.stringify({notes:[{at:0,d:1,spots}]}),details)).toThrow();
    }
    expect(() => importLine('C2',details)).toThrow(/E2/);
    expect(() => importLine('https://youtu.be/example',details)).toThrow();
  });
  it('takes tempo, timing, meter, pitch and dynamics from a supplied MIDI part', () => {
    const bytes = writeMidi({header:{ format:0,numTracks:1,ticksPerBeat:480 },tracks:[[
      {deltaTime:0,type:'timeSignature',numerator:3,denominator:4,metronome:24,thirtyseconds:8},
      {deltaTime:0,type:'setTempo',microsecondsPerBeat:500000},
      {deltaTime:240,type:'noteOn',channel:0,noteNumber:64,velocity:94},
      {deltaTime:720,type:'noteOff',channel:0,noteNumber:64,velocity:0}
    ]]});
    const l=importMidi(Uint8Array.from(bytes),details);
    expect([l.tempo,l.beats]).toEqual([120,3]);
    const n=l.bars[0].notes[0];
    expect([n.at,n.d,pitch(n.spots[0]),n.vel]).toEqual([.5,1.5,64,94/127]);
  });
  it('does not create music from silence and keeps rests in editable detected notes', () => {
    expect(()=>detectMelody(new Float32Array(48000),48000,80)).toThrow(/clear/);
    expect(melodyText([{at:0,d:.5,midi:61},{at:1,d:1,midi:64}])).toBe('C#4:0.5 R:0.5 E4:1');
  });
});

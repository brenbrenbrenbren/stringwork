import { expect, test } from 'vitest';
import { PATTERNS, patternInfo, shape } from '../src/core/patterns';
import { pitch, mod12, chordTones } from '../src/core/theory';
import { transposeLickToTonic } from '../src/core/writer';

test('each shape keeps its arpeggios, phrases and slide playable in every key', () => {
  expect(new Set(PATTERNS.map(p=>p.id)).size).toBe(180);
  for (const src of PATTERNS) for (let tonic=0; tonic<12; tonic++) {
    const {scale,low,line,dest}=patternInfo(src.id)!;
    const lick=transposeLickToTonic(src,tonic);
    const notes=lick.bars.flatMap(b=>b.notes);
    const msg=src.id+' in '+tonic;
    expect(shape(scale,tonic,low).some(p=>mod12(pitch(p))===tonic)).toBe(true);
    if (line<3 || line>=7) expect(notes.some(n=>mod12(pitch(n.spots[0])-tonic)===scale.color),msg).toBe(true);
    notes.forEach(({at,spots:[spot],how},i)=>{
      const base=line===2 && i>=4 ? dest : low;
      expect(spot.f>=base && spot.f<=base+4,msg).toBe(true);
      expect(scale.steps,msg).toContain(mod12(pitch(spot)-tonic));
      const chords=lick.chords[Math.floor(at/4)];
      if (at%2===0 || (line>=3 && line<=6)) expect(chordTones(chords[Math.floor(at%4*chords.length/4)]),msg).toContain(mod12(pitch(spot)));
      expect(notes[i].d,msg).toBeGreaterThan(0);
      if (how) expect(spot.s,msg).toBe(notes[i-1].spots[0].s);
    });
    if (line>=3 && line<=6) {
      for(const bar of lick.bars) for(const [i,chord] of lick.chords[bar.seed].entries()) {
        const played=bar.notes.filter(n=>Math.floor(n.at%4*lick.chords[bar.seed].length/4)===i);
        expect(new Set(played.map(n=>mod12(pitch(n.spots[0])))),msg).toEqual(new Set(chordTones(chord)));
      }
    }
    if (line===7 || line===8) {
      const pitches=notes.map(n=>pitch(n.spots[0]));
      expect(pitches.at(-1)!-pitches[0]).toBe(line===7?12:-12);
    }
    if (line===2) {
      expect(notes[4].how).toBe('slide');
      expect((notes[4].spots[0].f-notes[3].spots[0].f)*Math.sign(dest-low)).toBeGreaterThan(0);
    }
  }
});

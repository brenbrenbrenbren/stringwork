import { expect, test } from 'vitest';
import { PATTERNS, patternInfo, shape } from '../src/core/patterns';
import { pitch, mod12, chordTones } from '../src/core/theory';
import { transposeLickToTonic } from '../src/core/writer';

test('each shape has two original lines and a true neighboring slide in every key', () => {
  expect(new Set(PATTERNS.map(p=>p.id)).size).toBe(54);
  for (const src of PATTERNS) for (let tonic=0; tonic<12; tonic++) {
    const {scale,low,line,dest}=patternInfo(src.id)!;
    const lick=transposeLickToTonic(src,tonic);
    const notes=lick.bars.flatMap(b=>b.notes);
    const msg=src.id+' in '+tonic;
    expect(shape(scale,tonic,low).some(p=>mod12(pitch(p))===tonic)).toBe(true);
    expect(notes.some(n=>mod12(pitch(n.spots[0])-tonic)===scale.color),msg).toBe(true);
    notes.forEach(({at,spots:[spot],how},i)=>{
      const base=line===2 && i>=4 ? dest : low;
      expect(spot.f>=base && spot.f<=base+4,msg).toBe(true);
      expect(scale.steps,msg).toContain(mod12(pitch(spot)-tonic));
      if (at%2===0) expect(chordTones(lick.chords[Math.floor(at/4)][at%4/2]),msg).toContain(mod12(pitch(spot)));
      if (how) expect(spot.s,msg).toBe(notes[i-1].spots[0].s);
    });
    if (line===2) {
      expect(notes[4].how).toBe('slide');
      expect((notes[4].spots[0].f-notes[3].spots[0].f)*Math.sign(dest-low)).toBeGreaterThan(0);
    }
  }
});

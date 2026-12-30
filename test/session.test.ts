import { expect, test } from 'vitest';
import { dailySession, likedLines } from '../src/core/session';
import { STARTER_REPERTOIRE as catalog } from '../src/core/repertoire';
import { describeLick, createProgress } from '../src/core/taste';
import { defaultPreferences } from '../src/ui/store';
import { mergeChoices, shareChoices } from '../src/core/transfer';
import { chordTones, mod12, pitch } from '../src/core/theory';
import { transposeLickToTonic } from '../src/core/writer';

const mills=catalog.find(l=>l.id==='side-light')!;
const sutton=catalog[0];
test('session starts on the chosen song and resolves with a playable answer',()=>{
  const queue=dailySession(mills,[mills,sutton]);
  expect(queue.slice(0,2)).toEqual([mills,sutton]);
  expect(queue[2].teaches).toMatch(/Blake Mills.*sparse.*Bryan Sutton.*rolls/);
  expect(queue[2].bars[0].notes).toHaveLength(3);
  expect(queue[2].bars[1].notes).toHaveLength(7);
  for(const l of catalog) for(let day=0;day<6;day++){
    const last=dailySession(l,[l],new Date(2026,1,day)).at(-1)!;
    for (let t=0;t<12;t++){
      const song=transposeLickToTonic(last,t);
      song.bars.forEach((bar,i)=>bar.notes.forEach(n=>{
        expect(n.d>0 && n.spots.every(s=>s.f>=0 && s.f<=12 &&
          chordTones(song.chords[i][0]).includes(mod12(pitch(s))))).toBe(true);
      }));
    }
  }
});
test('only Discover data moves and merging twice is harmless',()=>{
  const phone=defaultPreferences(), tablet=defaultPreferences();
  phone.sound.studioToken='secret';
  phone.customLicks=[{...mills,id:'private',title:'Personal song'}];
  phone.swipes=[mills,sutton].map((l,i)=>({id:l.id,at:i+100,verdict:'like',listenedSec:5,features:describeLick(l).features}));
  phone.tasteCount=2;
  tablet.homeTonic=4;
  tablet.progress[mills.id]={...createProgress(mills.id,'favourite'),totalReps:43};
  const text=shareChoices(phone);
  expect(text).not.toMatch(/Personal song|secret|progress|sound/);
  const {next}=mergeChoices(tablet,text);
  expect(next.homeTonic).toBe(4);
  expect(next.progress[mills.id]).toEqual(tablet.progress[mills.id]);
  expect(likedLines(next,catalog)).toEqual([sutton,mills]);
  expect(mergeChoices(next,text)).toEqual({added:0,next});
  expect(()=>mergeChoices(next,'{}')).toThrow();
});
test('two likes from the same player invite a contrasting answer',()=>{
  const other=catalog.find(l=>l.id==='switchback')!;
  const late=catalog.find(l=>l.id==='late-turn')!;
  expect(dailySession(other,[other,late]).at(-1)?.teaches).toContain('Your answer');
  const draft={...other,id:'take-xyz-0'};
  const set=dailySession(draft,[draft,other,mills,late]);
  expect(set).toHaveLength(4);
  expect(set[0]).toBe(draft);
  expect(set[3].teaches).toContain('Blake Mills');
  expect(set[3].teaches).toContain('Bryan Sutton');
});
test('a generated Discover pick travels as notes and a later pass preserves the save',()=>{
  const phone=defaultPreferences(), tablet=defaultPreferences();
  const line={...mills,id:'take-abc-1',custom:true};
  phone.customLicks=[line];
  phone.swipes=[{id:line.id,at:123,verdict:'like',listenedSec:2,features:describeLick(line).features}];
  const transferred=mergeChoices(tablet,shareChoices(phone)).next;
  expect(transferred.customLicks[0].bars.flatMap(b=>b.notes.map(n=>n.spots))).toEqual(line.bars.flatMap(b=>b.notes.map(n=>n.spots)));
  phone.swipes[0].at++;
  phone.swipes[0].verdict='pass';
  const updated=mergeChoices(transferred,shareChoices(phone)).next;
  expect(updated.progress[line.id].shelf).toBe('repertoire');
  expect(updated.swipes[0].verdict).toBe('pass');
});

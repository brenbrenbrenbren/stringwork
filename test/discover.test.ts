import { describe, expect, it } from 'vitest';
import { PICKED_RUN, STARTER_REPERTOIRE as catalog } from '../src/core/repertoire';
import { describeLick, rankDiscoverFeed, scoreLickAppeal, tasteSummary, updateTasteWeights } from '../src/core/taste';
import { importPrivateBackup, exportPrivateBackup } from '../src/ui/store';
import { swipeDirection } from '../src/ui/discover';

describe('Discover choices', () => {
  it('distinguishes three deliberate directions and ignores downward or diagonal drags', () => {
    expect(swipeDirection(103, 25)).toBe('like');
    expect(swipeDirection(-86, -30)).toBe('pass');
    expect(swipeDirection(-20, -95)).toBe('favourite');
    expect(swipeDirection(4, 120)).toBeUndefined();
    expect(swipeDirection(62, -62)).toBeUndefined();
  });

  it('extracts performance traits, including techniques absent from the author tags', () => {
    const original = describeLick(PICKED_RUN);
    expect(original.features).toEqual(expect.arrayContaining([
      'style:country', 'feel:flow', 'tempo:fast', 'level:hard', 'skill:slide', 'skill:hammer', 'skill:pull'
    ]));
    expect(original.features).not.toContain('skill:double-stops');
    const harmony = describeLick(catalog[1]);
    expect(harmony.features).toContain('skill:double-stops');
    expect(new Set(catalog.map(l => describeLick(l).level)).size).toBe(3);
    expect(describeLick({...PICKED_RUN, tempo: 46}).level).toBe('level:easy');
    expect(new Set(original.features).size).toEqual(original.features.length);
  });

  it('learns from likes, loves and skips with no penalty for Later', () => {
    const { features } = describeLick(PICKED_RUN);
    const like = updateTasteWeights({}, features, 'like', 4);
    const love = updateTasteWeights({}, features, 'favourite', 4);
    const quick = updateTasteWeights({}, features, 'pass', 1);
    const skip = updateTasteWeights({}, features, 'pass', 5);
    expect(updateTasteWeights(like, features, 'later', 2)).toEqual(like);
    expect(love['skill:slide']).toBe(2 * like['skill:slide']);
    expect(skip['tempo:fast']).toBeLessThan(quick['tempo:fast']);
    expect(quick['tempo:fast']).toBeLessThan(0);
    expect(tasteSummary(love).every(r => r.more.length && !r.less.length)).toBe(true);
    expect(tasteSummary(skip).every(r => r.less.length && !r.more.length)).toBe(true);
    expect(scoreLickAppeal(PICKED_RUN, love).score).toBeGreaterThan(scoreLickAppeal(catalog[6], love).score);
  });

  it('actually serves a contrast on the fifth pick and keeps its order stable on redraw', () => {
    const weights = updateTasteWeights({}, describeLick(PICKED_RUN).features, 'like', 5);
    const next = (n: number) => rankDiscoverFeed(catalog, weights, [], 'for-you', n)[0];
    expect(next(3).lick.id).toBe(PICKED_RUN.id);
    const surprise = next(4);
    expect(surprise.reason).toBe('A change of feel');
    expect(surprise.lick.id).not.toBe(PICKED_RUN.id);
    expect(next(4)).toEqual(surprise);
    expect(next(5).lick.id).toBe(PICKED_RUN.id);
    expect(next(9).reason).toBe('A change of feel');
    const denied = Object.fromEntries(describeLick(catalog[1]).features.map(f => [f, -5]));
    expect(rankDiscoverFeed([PICKED_RUN, catalog[1]],denied,[],'for-you',4)[0].reason).not.toBe('A change of feel');
  });

  it('adds missing dimensions to legacy votes once and never replays them after a reset', () => {
    const old = {
      tasteWeights: { 'skill:skip': 3.8 }, homeTonic: 5,
      swipes: [{ id: PICKED_RUN.id, verdict: 'like', at: 5, listenedSec: 5, features: ['skill:skip'] }],
    };
    const restored = importPrivateBackup(JSON.stringify(old));
    expect(restored.tasteCount).toBe(1);
    expect(restored.tasteWeights['skill:skip']).toBe(3.8);
    expect(restored.tasteWeights['skill:slide']).toBe(1);
    expect(importPrivateBackup(exportPrivateBackup(restored)).tasteWeights).toEqual(restored.tasteWeights);
    const reset = importPrivateBackup(exportPrivateBackup({...restored, tasteWeights:{}, tasteCount:0}));
    expect(reset.tasteWeights).toEqual({});
    expect(reset.swipes).toEqual(old.swipes);
    expect(reset.homeTonic).toBe(5);
  });
});

import { players, playerFor } from '../src/core/players';
it('links every player study to playable music and gives opposite votes distinct next influences',()=>{
  for(const p of players) {
    expect(p.video).toMatch(/^[\w-]{11}$/);
    for(const id of p.scores) expect(catalog.some(l=>l.id===id)).toBe(true);
  }
  for(const l of catalog) expect(playerFor(l.id)).toBeDefined();
  const next=(v:'like'|'pass')=>rankDiscoverFeed(catalog.slice(1),
    updateTasteWeights({},describeLick(PICKED_RUN).features,v,5),[],'for-you')[0].lick;
  expect(playerFor(next('like').id)).toBe(playerFor(PICKED_RUN.id));
  expect(playerFor(next('pass').id)).not.toBe(playerFor(PICKED_RUN.id));
});

import { styleStory } from '../src/ui/players';
import { defaultPreferences } from '../src/ui/store';
import { createProgress } from '../src/core/taste';
it('separates changes in listening from logged practice and respects taste resets',()=>{
  const prefs=defaultPreferences();
  prefs.swipes=Array.from({length:12},(_,i)=>({
    id:i<2?'late-turn':'side-light',verdict:'like',at:i,features:[],listenedSec:5,
  }));
  prefs.tasteCount=12;
  prefs.progress['fence-line']={...createProgress('fence-line'),totalReps:9};
  const html=styleStory(prefs,catalog);
  expect(html).toMatch(/Earlier picks.*Bryan Sutton/s);
  expect(html).toMatch(/Last 10 ratings.*Blake Mills/s);
  expect(html).toMatch(/9 logged reps.*Stuart Duncan/s);
  prefs.tasteCount=0;
  expect(styleStory(prefs,catalog)).not.toContain('Bryan Sutton');
});

import { editions } from '../src/core/editions';
import { chordTones, mod12, pitch } from '../src/core/theory';
it('keeps each edition playable, attributed and aligned with its backing changes',()=>{
  expect(new Set(catalog.map(l=>l.id)).size).toBe(catalog.length);
  for (const p of editions.flat()) {
    expect(p.studies.length).toBeGreaterThanOrEqual(2);
    for (const s of p.studies) {
      const line=catalog.find(l=>l.id===s.id)!;
      expect(describeLick(line).features).toContain('player:'+p.name);
      expect(line.bars).toHaveLength(2);
      for(const n of line.bars.flatMap(b=>b.notes)){
        expect(n.d).toBeGreaterThan(0);
        if(n.at%2===0) {
          const chord=line.chords[Math.floor(n.at/4)][(n.at%4)/2];
          expect(n.spots.some(spot=>chordTones(chord).includes(mod12(pitch(spot)))),s.title+' '+n.at).toBe(true);
        }
      }
    }
  }
});

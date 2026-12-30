import { playerFor, players } from './players';
import { afterDays, certifiedKeys } from './reviews';
import { MASTERY_SHIFTS, pitch } from './theory';
import type { KeyMastery, Lick, LickProgress, SwipeRecord, SwipeVerdict } from './types';

const styleNames = {
  mix: 'Mixed phrasing', sixths: 'Singing sixths', thirds: 'Melodic thirds', steel: 'Pedal steel',
  melody: 'Vocal lines', open: 'Open strings', fiddle: 'Fiddle lines', arpeggio: 'Arpeggios',
  scale: 'Scale runs', skip: 'String skips', approach: 'Approach notes', chromatic: 'Chromatic runs',
};

const names: Record<string, string> = {
  'skill:syncopation':'Syncopation', 'skill:alternating-bass':'Alternating bass',
  'skill:crosspicking':'Crosspicking', 'skill:fingerstyle':'Fingerstyle', 'skill:fiddle':'Fiddle phrasing',
  'style:country': 'Flatpicked country',
  'skill:double-stops': 'Double stops', 'skill:slide': 'Slides', 'skill:hammer': 'Hammer-ons',
  'skill:pull': 'Pull-offs', 'skill:skip': 'String skips', 'skill:position-shift': 'Position shifts',
  'skill:voice-leading': 'Voice leading', 'skill:open': 'Ringing strings', 'skill:thirds': 'Thirds',
  'skill:sixths': 'Sixths', 'skill:run': 'Picked runs', 'skill:arpeggio': 'Arpeggios',
  'skill:chromatic': 'Chromatic moves', 'skill:approach': 'Approach notes',
  'feel:serene': 'Lyrical', 'feel:waltz': 'Waltz pulse', 'feel:lively': 'Lively',
  'feel:speed': 'Driving', 'feel:flow': 'Flowing', 'feel:space': 'Spacious',
  'tempo:slow': 'Up to 75 bpm', 'tempo:mid': '76–95 bpm', 'tempo:fast': '96+ bpm',
  'level:easy': 'Gentle', 'level:medium': 'Moderate', 'level:hard': 'Demanding',
  'texture:single': 'Single-note lines', 'texture:mixed': 'Occasional harmony', 'texture:pairs': 'Frequent harmony',
  'length:short': 'Short phrases', 'length:long': 'Longer lines', 'length:solo': 'Full solos',
  'density:sparse': 'Space between notes', 'density:medium': 'Steady motion', 'density:flowing': 'Busy lines',
};
for (const p of players) names['player:'+p.name]=p.name;
for (const [key, label] of Object.entries(styleNames)) names['style:' + key] = label;

export function traitName(key: string): string {
  return names[key] ?? key.split(':').at(-1)!.replaceAll('-', ' ');
}

/** Read the score at its written tempo. A slow listening pass or a change of
 * home key shouldn't turn a demanding line into a different recommendation. */
export function describeLick(line: Lick) {
  const notes = line.bars.flatMap(b => b.notes);
  const style = line.features.find(f => f.startsWith('style:')) ?? 'style:' + line.wish.style;
  const tempo = line.tempo <= 75 ? 'tempo:slow' : line.tempo < 96 ? 'tempo:mid' : 'tempo:fast';
  const techniques = new Set<string>();
  const attacks = new Map<number, number[]>();
  let jumps = 0;
  let previous: number | undefined;
  for (const n of notes) {
    if (n.how) techniques.add('skill:' + n.how);
    if (n.ring) techniques.add('skill:open');
    const simultaneous = attacks.get(n.at) ?? [];
    for (const spot of n.spots) simultaneous.push(pitch(spot));
    attacks.set(n.at, simultaneous);
    const high = n.spots.at(-1);
    if (high && high.f > 0) {
      if (previous !== undefined && Math.abs(high.f - previous) >= 4) jumps++;
      previous = high.f;
    }
  }
  let pairs = 0;
  for (const chord of attacks.values()) {
    if (chord.length < 2) continue;
    pairs++;
    const interval = Math.max(...chord) - Math.min(...chord);
    if ([3, 4].includes(interval)) techniques.add('skill:thirds');
    if ([8, 9].includes(interval)) techniques.add('skill:sixths');
  }
  if (pairs) techniques.add('skill:double-stops');
  if (jumps >= 2) techniques.add('skill:position-shift');
  const size = Math.max(1, attacks.size);
  const rate = size * line.tempo / (60 * Math.max(1, line.bars.length * line.beats));
  // Include the quickest two beats so a few fast changes in a sparse phrase
  // don't disappear into the average. Chord tones count as one attack.
  const beats = [...attacks.keys()].sort((a,b) => a - b);
  let peak = 0;
  for (let first = 0, end = 0; first < beats.length; first++) {
    while (end < beats.length && beats[end] < beats[first] + 2) end++;
    peak = Math.max(peak, (end - first) * line.tempo / 120);
  }
  const texture = pairs / size < .12 ? 'texture:single' : pairs / size < .3 ? 'texture:mixed' : 'texture:pairs';
  const load = .45 * rate + .55 * peak + 1.8 * pairs / size + 2 * jumps / size + (techniques.has('skill:slide') ? .16 : 0);
  const level = load < 2.25 ? 'level:easy' : load < 3.35 ? 'level:medium' : 'level:hard';
  const feel = line.beats === 3 ? 'feel:waltz' : line.features.find(f => f.startsWith('feel:'))
    ?? (rate < 2 ? 'feel:space' : 'feel:flow');
  const tags = line.features.filter(f => !f.startsWith('voice:') &&
    !['skill:slide','skill:hammer','skill:pull','skill:double-stops'].includes(f));
  const player=playerFor(line.id);
  if (player) tags.push('player:'+player.name);
  if (line.skills.includes('Crosspicking')) techniques.add('skill:crosspicking');
  const features = [...new Set([style, feel, tempo, level, texture, ...techniques, ...tags])];
  return { style, feel, tempo, level, techniques: [...techniques], features };
}

const WEIGHT_DELTA: Record<SwipeVerdict, number> = { like: 1, favourite: 2, later: 0, pass: -.85 };

export function updateTasteWeights(
  current: Record<string, number>, features: string[], verdict: SwipeVerdict, listenedSec: number,
): Record<string, number> {
  if (verdict === 'later') return { ...current };
  let step = WEIGHT_DELTA[verdict];
  if (verdict === 'pass' && listenedSec < 2.5) step *= .4;
  if (verdict !== 'pass' && listenedSec > 10) step *= 1.15;
  const next = { ...current };
  for (const f of new Set(features)) {
    next[f] = Math.max(-5, Math.min(6, Number(((current[f] ?? 0) * .96 + step).toFixed(3))));
  }
  return next;
}

const importance: Record<string, number> = {
  player: 2.6, style: 1.3, feel: 1, skill: 1.15, texture: .8, tempo: .75, level: .7, density: .35, length: .25,
};

export function scoreLickAppeal(lick: Lick, weights: Record<string, number>) {
  const { features } = describeLick(lick);
  const skills = features.filter(f => f.startsWith('skill:')).length;
  let score = 0;
  let topTrait: string | null = null;
  let best = .28;
  for (const feature of features) {
    const group = feature.split(':')[0];
    const value = (weights[feature] ?? 0) * (importance[group] ?? 0);
    // A line with many technique tags shouldn't win simply by having more tags.
    score += group === 'skill' ? value / Math.sqrt(skills) : value;
    if (value > best) { best = value; topTrait = feature; }
  }
  return { score, topTrait };
}

export function tasteSummary(weights: Record<string, number>) {
  const groups = [
    ['player','Players'], ['style', 'Style'], ['feel', 'Feel'], ['tempo', 'Tempo'], ['level', 'Difficulty'], ['skill', 'Technique'],
  ];
  return groups.map(([prefix, label]) => {
    const rows = Object.entries(weights)
      .filter(([key]) => key.startsWith(prefix + ':') && names[key])
      .sort((a, b) => b[1] - a[1]);
    const limit = prefix === 'skill' ? 5 : 2;
    const labels = (items: typeof rows) => items.slice(0, limit).map(([key]) => traitName(key));
    const less = rows.filter(([, v]) => v < -.1).sort((a,b) => a[1] - b[1]);
    return { label, more: labels(rows.filter(([, v]) => v > .1)), less: labels(less) };
  });
}

export function rankDiscoverFeed(
  catalog: Lick[], weights: Record<string, number>, swipes: SwipeRecord[],
  filter: 'for-you' | 'runs' | 'fiddle' | 'solos' | 'later' | 'speed',
  ratings = swipes.filter(s => s.verdict !== 'later').length,
): { lick: Lick; reason: string }[] {
  const latestById = new Map(swipes.map(s => [s.id, s]));
  const filtered = catalog.filter(l => {
    const prev = latestById.get(l.id);
    if (filter === 'later') return prev?.verdict === 'later';
    if (prev) return false;
    if (filter === 'runs') return l.features.includes('skill:run') || ['fiddle','skip','chromatic','arpeggio','approach','scale'].includes(l.wish.style);
    if (filter === 'fiddle') return l.features.includes('skill:fiddle') || l.defaultVoice === 'violin';
    if (filter === 'solos') return l.length === 'solo' || l.length === 'long';
    if (filter === 'speed') return l.features.includes('skill:chromatic') || l.features.includes('feel:speed');
    return true;
  });
  const scored = filtered.map(lick => ({ lick, ...scoreLickAppeal(lick, weights) }));
  scored.sort((a, b) => b.score - a.score);
  // Choose the actual next card, not a slot deeper in a list re-ranked after
  // every vote. Determinism keeps the sound, score and Undo on the same piece.
  let contrast: typeof scored[number] | undefined;
  if (filter === 'for-you' && ratings % 5 === 4 && scored.length > 1) {
    const top = describeLick(scored[0].lick);
    const index = scored.findIndex(({ lick, score }, i) => {
      if (!i || score < -3) return false;
      const other = describeLick(lick);
      return other.style !== top.style && (other.feel !== top.feel || other.tempo !== top.tempo);
    });
    if (index > 0) {
      contrast = scored.splice(index, 1)[0];
      scored.unshift(contrast);
    }
  }
  return scored.map(item => ({
    lick: item.lick,
    reason: filter === 'later' ? 'Saved for later' : item === contrast ? 'A change of feel'
      : item.topTrait && item.score > .5 ? 'More like your picks · ' + traitName(item.topTrait) : '',
  }));
}

export function createProgress(lickId: string, shelf: LickProgress['shelf'] = 'repertoire'): LickProgress {
  const now = Date.now();
  const keys: KeyMastery[] = MASTERY_SHIFTS.map((shift) => ({
    shift,
    tempoPct: 75,
    streak: 0,
    cleanAtTarget: false,
    lastPracticed: 0,
  }));
  return { lickId, shelf, keys, dueAt: now, totalReps: 0, updatedAt: now };
}

/**
 * Record a Clean or Missed rep in a specific transposition shift.
 * Three clean reps played at >=95% certify a key. Listen has its own
 * tempo ladder, separate from the streak that certifies a key.
 * A lick counts as fully Learned only when all 3 keys (home + fourth + whole-step down) are certified!
 */
export function recordPracticeRep(
  progress: LickProgress,
  keyShift: number,
  clean: boolean,
  playedPct?: number,
  listen?: { at: number; nextPct: number },
): { next: LickProgress; keyCertifiedNow: boolean; fullyMasteredNow: boolean; newTempoPct: number; suggestTightLoop: boolean } {
  const now = listen?.at ?? Date.now();
  const next: LickProgress = structuredClone(progress);
  let km = next.keys.find((k) => k.shift === keyShift);
  if (!km) {
    km = { shift: keyShift, tempoPct: 75, streak: 0, cleanAtTarget: false, lastPracticed: 0 };
    next.keys.push(km);
  }

  if (playedPct !== undefined) km.tempoPct = playedPct;
  const wasCert = km.cleanAtTarget;
  const wasAll = isFullyMastered(next);
  let suggestTightLoop = false;

  if (clean) {
    km.streak = km.tempoPct >= 95 ? km.streak + 1 : 0;
    km.tempoPct = listen?.nextPct ?? Math.min(125, km.tempoPct + (km.tempoPct < 95 ? 5 : 4));
    if (km.tempoPct >= 95 && km.streak >= 3) {
      km.cleanAtTarget = true;
    }
  } else {
    suggestTightLoop = km.streak === 0; // consecutive miss -> loop the tough half
    km.streak = 0;
    km.tempoPct = listen?.nextPct ?? Math.max(25, km.tempoPct - 6);
  }

  km.lastPracticed = now;
  next.totalReps += 1;
  next.updatedAt = now;

  // Spaced repetition interval grows once keys are certified
  const days = [1, 2, 3, 7][certifiedKeys(next)];
  next.dueAt = afterDays(now, days);

  return {
    next,
    keyCertifiedNow: !wasCert && km.cleanAtTarget,
    fullyMasteredNow: !wasAll && isFullyMastered(next),
    newTempoPct: km.tempoPct,
    suggestTightLoop,
  };
}

export function isFullyMastered(progress: LickProgress | undefined): boolean {
  if (!progress) return false;
  return certifiedKeys(progress) === MASTERY_SHIFTS.length;
}

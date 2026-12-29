import { MASTERY_SHIFTS } from './theory';
import type { KeyMastery, Lick, LickProgress, SwipeRecord, SwipeVerdict } from './types';

const WEIGHT_DELTA: Record<SwipeVerdict, number> = {
  like: 1.0,
  favourite: 1.8,
  later: 0,
  pass: -0.85,
};

/**
 * Update long-term taste weights from likes, favourites, later saves, and passes.
 * Passes after < 2.5 seconds carry reduced penalty so quick flicks don't distort taste.
 */
export function updateTasteWeights(
  current: Record<string, number>,
  features: string[],
  verdict: SwipeVerdict,
  listenedSec: number,
): Record<string, number> {
  const next = { ...current };
  if (verdict === 'later') return next;
  let step = WEIGHT_DELTA[verdict];
  if (verdict === 'pass' && listenedSec < 2.5) {
    step *= 0.4;
  } else if ((verdict === 'like' || verdict === 'favourite') && listenedSec > 10) {
    step *= 1.15;
  }
  for (const f of features) {
    const prev = next[f] ?? 0;
    // Bounded smooth update so style evolves cleanly over months without runaway saturation
    next[f] = Math.max(-5, Math.min(6, Number((prev * 0.96 + step).toFixed(3))));
  }
  return next;
}

export function scoreLickAppeal(lick: Lick, weights: Record<string, number>): { score: number; topTrait: string | null } {
  let score = 0;
  let bestFeature: string | null = null;
  let bestVal = 0.35;
  for (const f of lick.features) {
    const w = weights[f] ?? 0;
    score += w;
    if (w > bestVal) {
      bestVal = w;
      bestFeature = f;
    }
  }
  return { score, topTrait: bestFeature };
}

const TRAIT_LABELS: Record<string, string> = {
  'skill:run': 'picked runs',
  'skill:sixths': 'singing sixths',
  'skill:thirds': 'melodic thirds',
  'skill:fiddle': 'fiddle-on-guitar phrasing',
  'skill:steel': 'oblique steel moves',
  'skill:open': 'ringing open strings',
  'skill:voice-leading': 'smooth voice leading',
  'skill:arpeggio': 'musical arpeggios',
  'skill:skip': 'string skips',
  'skill:chromatic': 'clean chromatic runs',
  'density:sparse': 'unhurried space',
  'feel:serene': 'calm, lyrical feel',
  'feel:waltz': '3/4 waltz pulse',
  'length:solo': 'full musical solos',
};

export function rankDiscoverFeed(
  catalog: Lick[],
  weights: Record<string, number>,
  swipes: SwipeRecord[],
  filter: 'for-you' | 'runs' | 'fiddle' | 'solos' | 'later' | 'speed',
): { lick: Lick; reason: string }[] {
  const latestById = new Map<string, SwipeRecord>();
  for (const s of swipes) latestById.set(s.id, s);

  const filtered = catalog.filter((l) => {
    const prev = latestById.get(l.id);
    if (filter === 'later') return prev?.verdict === 'later';
    if (prev) return false;
    if (filter === 'runs') return l.features.includes('skill:run') || ['fiddle', 'skip', 'chromatic', 'arpeggio', 'approach', 'scale'].includes(l.wish.style);
    if (filter === 'fiddle') return l.features.includes('skill:fiddle') || l.defaultVoice === 'violin';
    if (filter === 'solos') return l.length === 'solo' || l.length === 'long';
    if (filter === 'speed') return l.features.includes('skill:chromatic') || l.features.includes('feel:speed');
    return true;
  });

  const scored = filtered.map((lick) => {
    const { score, topTrait } = scoreLickAppeal(lick, weights);
    return { lick, score, topTrait };
  });

  scored.sort((a, b) => b.score - a.score);

  // Keep a contrasting choice near the front, even when one skill dominates.
  if (scored.length > 3 && scored[0].score > 0) {
    const contrast = scored.findIndex((x, i) => i > 2 && x.lick.wish.style !== scored[0].lick.wish.style && x.score >= 0);
    if (contrast > 2) scored.splice(2, 0, ...scored.splice(contrast, 1));
  }
  const result: { lick: Lick; reason: string }[] = [];
  const hasTaste = Object.keys(weights).length > 0;
  scored.forEach((item, i) => {
    let reason = '';
    if (filter === 'later') reason = 'Saved for a second listen';
    else if (hasTaste && item.topTrait && item.score > 0.5) {
      reason = `Matches your pull toward ${TRAIT_LABELS[item.topTrait] ?? item.topTrait.replace(/^[^:]+:/, '')}`;
    } else if (hasTaste && i === Math.min(2, scored.length - 1) && item.score <= 0.4) {
      reason = 'A change of feel';
    }
    result.push({ lick: item.lick, reason });
  });

  return result;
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
 * Clean raises tempo (+4%) and builds streak; 3 clean reps at >=95% certifies that key.
 * A lick counts as fully Learned only when all 3 keys (home + fourth + whole-step down) are certified!
 */
export function recordPracticeRep(
  progress: LickProgress,
  keyShift: number,
  clean: boolean,
  playedPct?: number,
): { next: LickProgress; keyCertifiedNow: boolean; fullyMasteredNow: boolean; newTempoPct: number; suggestTightLoop: boolean } {
  const now = Date.now();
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
    km.tempoPct = Math.min(125, km.tempoPct + (km.tempoPct < 95 ? 5 : 4));
    if (km.tempoPct >= 95 && km.streak >= 3) {
      km.cleanAtTarget = true;
    }
  } else {
    suggestTightLoop = km.streak === 0; // consecutive miss -> loop the tough half
    km.streak = 0;
    km.tempoPct = Math.max(25, km.tempoPct - 6);
  }

  km.lastPracticed = now;
  next.totalReps += 1;
  next.updatedAt = now;

  // Spaced repetition interval grows once keys are certified
  const certifiedCount = next.keys.slice(0, 3).filter((k) => k.cleanAtTarget).length;
  const days = certifiedCount === 3 ? 7 : certifiedCount === 2 ? 3 : certifiedCount === 1 ? 2 : 1;
  next.dueAt = now + days * 86_400_000;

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
  return progress.keys.slice(0, 3).every((k) => k.cleanAtTarget);
}

export function summarizeTaste(weights: Record<string, number>): string[] {
  return Object.entries(weights)
    .filter(([, v]) => v >= 0.6)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k]) => TRAIT_LABELS[k] ?? k.replace(/^[^:]+:/, ''));
}

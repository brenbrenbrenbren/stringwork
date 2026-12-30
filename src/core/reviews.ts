import { MASTERY_SHIFTS } from './theory';
import type { Lick, LickProgress } from './types';

// The three goals belong to the written key of the piece. Playing in other
// keys still counts as practice, but cannot replace one of those goals.
export function goalKeys(progress: LickProgress) {
  return MASTERY_SHIFTS.map(shift => progress.keys.find(k => k.shift === shift));
}

export function certifiedKeys(progress: LickProgress): number {
  return goalKeys(progress).filter(k => k?.cleanAtTarget).length;
}

export function afterDays(time: number, days: number): number {
  const date = new Date(time);
  return date.setDate(date.getDate() + days);
}

export function midnight(time: number): number {
  return new Date(time).setHours(0, 0, 0, 0);
}

export interface Review {
  lick: Lick;
  progress: LickProgress;
  lastPracticed: number;
  due: boolean;
}

/** Compare local dates, including the whole of today and any overdue work.
 * Join against playable notes so stale backup IDs never become queue entries. */
export function reviewShelf(catalog: Lick[], progress: Record<string, LickProgress>, now = Date.now()) {
  const tomorrow = midnight(afterDays(now, 1));
  const saved: Review[] = [];
  const seen = new Set<string>();
  for (const lick of catalog) {
    const p = progress[lick.id];
    if (!p || (p.shelf !== 'repertoire' && p.shelf !== 'favourite') || seen.has(lick.id)) continue;
    seen.add(lick.id);
    saved.push({
      lick, progress: p,
      lastPracticed: p.keys.reduce((last, k) => Math.max(last, k.lastPracticed || 0), 0),
      due: p.dueAt < tomorrow,
    });
  }
  saved.sort((a, b) => Number(b.progress.shelf === 'favourite') - Number(a.progress.shelf === 'favourite')
    || b.progress.updatedAt - a.progress.updatedAt);
  const due = saved.filter(r => r.due).sort((a, b) => a.progress.dueAt - b.progress.dueAt);
  return { saved, due, now };
}

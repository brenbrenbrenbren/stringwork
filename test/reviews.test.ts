import { afterEach, describe, expect, it, vi } from 'vitest';
import { PICKED_RUN } from '../src/core/repertoire';
import { practicePass, type PracticeRun } from '../src/core/practice';
import { certifiedKeys, goalKeys, reviewShelf } from '../src/core/reviews';
import { createProgress, isFullyMastered, recordPracticeRep } from '../src/core/taste';
import type { LickProgress } from '../src/core/types';

const line = (id: string) => ({ ...PICKED_RUN, id });
const now = new Date(2026, 2, 8, 8).getTime();
const day = (offset: number) => new Date(2026, 2, 8 + offset).getTime();
function progress(id: string, dueAt: number, shelf: LickProgress['shelf'] = 'repertoire') {
  return { ...createProgress(id, shelf), dueAt };
}

describe('daily practice', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uses local midnight, includes overdue and later today, pins favourites only in the library', () => {
    const catalog = ['new', 'old', 'today', 'future', 'later', 'preview', 'new'].map(line);
    const records = {
      new: progress('new', now), old: progress('old', day(-2)),
      today: progress('today', day(1) - 1, 'favourite'), future: progress('future', day(1)),
      later: progress('later', now, 'later'), preview: progress('preview', now, 'practice'),
      stale: progress('stale', now),
    };
    const { due, saved } = reviewShelf(catalog, records, now);
    expect(due.map(r => r.lick.id)).toEqual(['old', 'new', 'today']);
    expect(saved[0].lick.id).toBe('today');
    expect(saved).toHaveLength(4);
    expect(reviewShelf(catalog, records, day(1)).due.at(-1)?.lick.id).toBe('future');
    expect(reviewShelf(catalog, {}, now).saved).toEqual([]);
  });

  it('takes recency from practice in any key, not a like or a change of shelf', () => {
    const p = progress('line', now);
    p.updatedAt = now;
    const read = () => reviewShelf([line('line')], { line: p }, now).saved[0];
    expect(read().lastPracticed).toBe(0);
    p.keys[1].lastPracticed = day(-6);
    p.keys.unshift({ ...p.keys[0], shift: 3, cleanAtTarget: true, lastPracticed: day(-2) });
    expect(read().lastPracticed).toBe(day(-2));
    expect(goalKeys(p).map(k => k?.shift)).toEqual([0, 5, -2]);
    expect(certifiedKeys(p)).toBe(0);
    expect(isFullyMastered(p)).toBe(false);
    expect(isFullyMastered({ ...p, keys: [] })).toBe(false);
  });

  it.each([[0, 1], [1, 2], [2, 3], [3, 7]])('schedules %i learned keys in %i local days', (count, days) => {
    for (const month of [2, 9]) {
      // Late on the eve of the spring or fall clock change in North America.
      const start = new Date(2026, month, month === 2 ? 7 : 31, month === 2 ? 23 : 0, 30);
      vi.spyOn(Date, 'now').mockReturnValue(start.getTime());
      const p = createProgress('line');
      p.keys.forEach((k, i) => { k.cleanAtTarget = i < count; });
      const { next } = recordPracticeRep(p, 2, false);
      const expected = new Date(start);
      expected.setDate(start.getDate() + days);
      expect(next.dueAt).toBe(expected.getTime());
      expect(reviewShelf([line('line')], { line: next }, start.getTime()).due).toHaveLength(0);
      expect(isFullyMastered(next)).toBe(count === 3);
    }
  });

  it('finishes a one-lick set after three plays or three pairs and keeps individual practice looping', () => {
    const run: PracticeRun = { start: 75, ramp: false, mode: 'lead', pieces: 1, finite: true };
    expect(practicePass(run, 2)?.rep).toBe(3);
    expect(practicePass(run, 3)).toBeNull();
    expect(practicePass({ ...run, mode: 'turns' }, 5)?.response).toBe(true);
    expect(practicePass({ ...run, mode: 'turns' }, 6)).toBeNull();
    expect(practicePass({ ...run, finite: false }, 20)?.rep).toBe(21);
  });
});

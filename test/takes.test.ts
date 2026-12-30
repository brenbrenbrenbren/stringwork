import { describe, expect, it, vi } from 'vitest';
import { comparisonPair, deleteTake, readTake, saveTake, temporaryTakes, type Take } from '../src/audio/takes';

const home = { tonic: 9, minor: false };
const other = { tonic: 2, minor: false };
function take(days: number, key = home): Take {
  const recordedAt = new Date(2026, 2, 12 - days, 12).getTime();
  return { id: String(days), title: 'Study', lickId: 'line', recordedAt, key, durationSec: 8, tempo: 80, mime: 'audio/mp4', peaks: [] };
}

describe('take history', () => {
  it('pairs the current key with the closest take to a week earlier, across a clock change', () => {
    const latest = take(0);
    const week = take(7);
    const all = [take(-1, other), latest, take(1), { ...week, key: { ...home, minor: true } }, week, take(15)];
    expect(comparisonPair(all, home)).toEqual([week, latest]);
    expect(comparisonPair([latest, take(1), take(6), take(10)], home)).toEqual([take(6), latest]);
  });

  it('supports two different keys and never compares a take against itself', () => {
    expect(comparisonPair([], home)).toBeUndefined();
    expect(comparisonPair([take(0)], home)).toBeUndefined();
    expect(comparisonPair([take(0, other), take(1)], home)).toEqual([take(1), take(0, other)]);
  });

  it('keeps a failed write playable and exportable in this tab until expressly deleted', async () => {
    vi.stubGlobal('indexedDB', { open() { throw new DOMException('No storage', 'QuotaExceededError'); } });
    try {
      const bytes = new Uint8Array([7, 8, 9]).buffer;
      const t = await saveTake(take(0), bytes);
      expect(t.temporary).toBe(true);
      expect(temporaryTakes()).toEqual([t]);
      const data = await readTake(t.id);
      expect(data).toEqual(bytes);
      expect(data).not.toBe(bytes);
      await deleteTake(t.id);
      expect(temporaryTakes()).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

import type { Key } from '../core/types';

export interface TakeContext {
  lickId: string;
  title: string;
  key: Key;
  tempo: number;
}

export interface Take extends TakeContext {
  id: string;
  recordedAt: number;
  durationSec: number;
  mime: string;
  peaks: number[];
  temporary?: boolean;
}

// Keep original compressed mic data apart from the small index. Opening the
// shelf should never read or decode a library of recordings into iPad memory.
const database = 'stringwork.takes.v1';
const unsaved = new Map<string, { take: Take; audio: ArrayBuffer }>();

async function transaction<T>(write: boolean, run: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(database, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('takes', { keyPath: 'id' });
      req.result.createObjectStore('audio');
    };
    req.onblocked = () => reject(new Error('Close other Stringwork tabs and try again.'));
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(['takes', 'audio'], write ? 'readwrite' : 'readonly');
      tx.onabort = () => reject(tx.error);
      try {
        const req = run(tx);
        tx.oncomplete = () => resolve(req.result);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

export async function listTakes(): Promise<Take[]> {
  const stored = await transaction<Take[]>(false, tx => tx.objectStore('takes').getAll());
  return [...temporaryTakes(), ...stored].sort((a, b) => b.recordedAt - a.recordedAt);
}

export function temporaryTakes() {
  return Array.from(unsaved.values(), v => v.take).reverse();
}

export async function saveTake(take: Take, audio: ArrayBuffer): Promise<Take> {
  try {
    await transaction(true, tx => {
      tx.objectStore('audio').add(audio, take.id);
      return tx.objectStore('takes').add(take);
    });
  } catch {
    // A full disk or private browsing must not silently discard the performance.
    take.temporary = true;
    unsaved.set(take.id, { take, audio });
  }
  return take;
}

export async function readTake(id: string): Promise<ArrayBuffer> {
  const data = unsaved.get(id)?.audio.slice(0) ??
    await transaction<ArrayBuffer | undefined>(false, tx => tx.objectStore('audio').get(id));
  if (!data) throw new Error('This take is no longer on the device.');
  return data;
}

export async function deleteTake(id: string): Promise<void> {
  if (unsaved.delete(id)) return;
  await transaction(true, tx => {
    tx.objectStore('audio').delete(id);
    return tx.objectStore('takes').delete(id);
  });
}

export function inKey(take: Take, key: Key) {
  return take.key.tonic === key.tonic && take.key.minor === key.minor;
}

// Newest first. Prefer the current key, then match the later take's key
// and look for a performance near the same time a week before.
export function comparisonPair(takes: Take[], key: Key): [Take, Take] | undefined {
  if (takes.length < 2) return;
  const latest = takes.find(t => inKey(t, key)) ?? takes[0];
  const others = takes.filter(t => t.id !== latest.id);
  const same = others.filter(t => inKey(t, latest.key));
  if (!same.length) return [takes[1], takes[0]];
  const target = new Date(latest.recordedAt);
  target.setDate(target.getDate() - 7);
  const distance = (t: Take) => Math.abs(t.recordedAt - target.getTime());
  const older = same.reduce((best, t) => distance(t) < distance(best) ? t : best);
  return [older, latest];
}

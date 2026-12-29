import { OPEN, pitch } from '../core/theory';
import type { Spot, VoiceId } from '../core/types';
import { nylonTuning } from './nylon-tuning';

// Embed the three guitar banks in the portable build because file:// pages
// cannot fetch adjacent samples in most browsers.
declare global {
  interface Window { stringworkAudio?: Record<string, string> }
}

export async function sampleBytes(path: string): Promise<ArrayBuffer> {
  const packed = window.stringworkAudio?.[path];
  if (packed) {
    const binary = atob(packed);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }
  const response = await fetch(new URL(path, document.baseURI));
  if (!response.ok) throw new Error('A recorded note is missing. Reload Stringwork to try again.');
  return response.arrayBuffer();
}

// With no specified fingering (only the chord accompaniment), play in open position.
export function fingerPosition(midi: number, string: number): Spot {
  const s = string < 0 ? OPEN.reduce<number>((i, p, j) => midi >= p ? j : i, 0) : string;
  const f = midi - OPEN[s];
  if (!Number.isInteger(f) || f < 0 || f > 17) throw new Error('This note is outside the fingerstyle guitar’s range.');
  return { s, f };
}

const bank = new Map<string, AudioBuffer>();
const pending = new Map<string, Promise<void>>();
export type SampledGuitar = 'fingerstyle' | 'picked' | 'electric';

export function isSampledGuitar(voice: VoiceId): voice is SampledGuitar {
  return voice === 'fingerstyle' || voice === 'picked' || voice === 'electric';
}

export function guitarAsset(voice: SampledGuitar, sp: Spot, velocity: number, take: number): string {
  if (voice === 'electric') {
    const layer = velocity < .66 ? 'p' : 'mf';
    return 'electric/' + pitch(sp) + '-' + layer + '-' + (1 + take % 2);
  }
  return voice + '/' + sp.s + '-' + sp.f;
}

/** The same written pitch can have a different tuning error on another string. */
export function tuningCents(asset?: string): number {
  const match = asset?.match(/^(picked|fingerstyle)\/(\d)-(\d+)$/);
  if (!match) return 0;
  const bank = match[1] === 'picked' ? nylonTuning.picked : nylonTuning.fingerstyle;
  return bank[Number(match[2])]?.[Number(match[3])] ?? 0;
}

// Only decode the notes the player will hear. Never change pitch to make up
// for a missing recording. The same pitch on two strings has two attacks.
export async function loadGuitarNotes(c: AudioContext, assets: string[]): Promise<void> {
  const wanted = new Set(assets);
  // A queued piece must not evict the notes that are still playing.
  if (!assets.length) return;
  const queue = [...wanted].filter(k => !bank.has(k));
  async function load() {
    while (queue.length) {
      const k = queue.shift()!;
      if (!pending.has(k)) {
        pending.set(k, sampleBytes('audio/' + k + '.mp3')
          .then(bytes => c.decodeAudioData(bytes))
          .then(buffer => { bank.set(k, buffer); })
          .finally(() => pending.delete(k)));
      }
      await pending.get(k);
    }
  }
  await Promise.all(Array.from({length: Math.min(6, queue.length)}, load));
}

export function guitarSample(asset: string): AudioBuffer {
  const buffer = bank.get(asset);
  if (!buffer) throw new Error('This guitar note hasn’t loaded yet.');
  return buffer;
}

export function trimGuitarNotes(): void {
  // Only called between runs, when there are no scheduled notes using this bank.
  while (bank.size > 28) bank.delete(bank.keys().next().value!);
}

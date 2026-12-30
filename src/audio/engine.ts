import { playingTouches, playTouch, warmTouches } from './noises';
import { fingerPosition, guitarSample, loadGuitarNotes, sampleBytes, trimGuitarNotes, isSampledGuitar, guitarAsset, tuningCents, type SampledGuitar } from './samples';
import { chordTones, mod12, pitch } from '../core/theory';
import { connectedRoom, connectedStrokes, playStroke, STRING_RELEASE, type Stroke } from './connected';
import type { Articulation, NoteEvent, PlayMode, SoundConfig, Span, VoiceId } from '../core/types';

export interface PlayPlan {
  notes: NoteEvent[];
  spans: Span[];
  beats: number;
  loop: [number, number];
  tempo: number; // effective BPM after slow-down
  mode: PlayMode;
  voice: VoiceId;
  backingLevel?: number;
  countIn?: boolean;
}

type LegacyBank = 'steel' | 'nylon' | 'violin';
type LocalVoice = LegacyBank | SampledGuitar;
type SampleManifest = Record<'steel' | 'nylon' | 'violin', Record<string, { mv?: string; hv?: string }>>;

interface ActiveVoice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  endTime: number;
  stringIdx: number;
}

interface ScheduledHit {
  at: number;
  assets?: string[];
  run: (when: number, beatSec: number) => void;
}

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let roomSend: GainNode | null = null;
let nylonRoom: AudioNode | undefined;
let roomLoading: Promise<void> | undefined;
let manifest: SampleManifest | null = null;

const bankBuffers: Record<'steel' | 'nylon' | 'violin', Map<number, { mv?: AudioBuffer; hv?: AudioBuffer }>> = {
  steel: new Map(),
  nylon: new Map(),
  violin: new Map(),
};
const loadingBanks = new Map<string, Promise<void>>();
const studioCache = new Map<string, AudioBuffer>();
let studioBridgeVoices: string[] = [];
const playingSources = new Set<AudioBufferSourceNode | OscillatorNode>();
const latestProfiles = new Map<string, string>();

function rememberRender(key: string, buffer: AudioBuffer): void {
  // Keep the decoded working set small during a long tempo ladder on iPad.
  studioCache.set(key, buffer);
  while (studioCache.size > 2) studioCache.delete(studioCache.keys().next().value!);
}

const IDB_NAME = 'stringwork.studio-audio.v1';
const IDB_STORE = 'renders';

function openAudioCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onblocked = () => resolve(null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetBytes(key: string): Promise<ArrayBuffer | null> {
  const db = await openAudioCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const r = tx.objectStore(IDB_STORE).get(key);
    r.onsuccess = () => resolve((r.result as ArrayBuffer | undefined) ?? null);
    r.onerror = () => resolve(null);
    tx.oncomplete = tx.onabort = () => db.close();
  });
}

async function idbPutBytes(key: string, bytes: ArrayBuffer): Promise<boolean> {
  const db = await openAudioCacheDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, key);
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onabort = () => { db.close(); resolve(false); };
  });
}

export async function probeStudioBridge(endpoint = config.studioEndpoint): Promise<{ ok: boolean; voices: string[] }> {
  const url = endpoint.trim().replace(/\/$/, '');
  if (!url) {
    studioBridgeVoices = [];
    return { ok: false, voices: [] };
  }
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) throw new Error('bad status');
    const data = (await res.json()) as { ok?: boolean; voices?: string[]; profile?: string };
    if (data.profile) {
      latestProfiles.set(url, data.profile);
      try { localStorage.setItem('stringwork.profile:' + url, data.profile); } catch { /* private browsing */ }
    }
    studioBridgeVoices = data.ok && Array.isArray(data.voices) ? data.voices.filter(v => v === 'guitar' || v === 'violin') : [];
    return { ok: studioBridgeVoices.length > 0, voices: studioBridgeVoices };
  } catch {
    studioBridgeVoices = [];
    return { ok: false, voices: [] };
  }
}

export function getStudioBridgeVoices(): string[] {
  return [...studioBridgeVoices];
}

let config: SoundConfig = {
  voice: 'connected',
  studioEndpoint: '',
  studioToken: '',
  backingLevel: 0.34,
  roomWet: 0.09,
  playingNoises: true,
  noiseLevel: .35,
};

let activeVoices: ActiveVoice[] = [];
let timerId = 0;
let playSeq = 0;
let loading = false;

export interface PlaybackOptions {
  /** Pure lookahead. Called before the next downbeat, including for studio rendering. */
  planAt?: (turn: number) => PlayPlan | null;
  onPass?: (turn: number) => void;
  onEnd?: (error?: string) => void;
}

interface Pass {
  turn: number;
  plan: PlayPlan;
  start: number;
  end: number;
  hits: ScheduledHit[];
  idx: number;
}
interface Transport {
  current: Pass;
  next?: Pass | null;
  error?: string;
  options: PlaybackOptions;
}
let state: Transport | null = null;

export function setSoundConfig(next: Partial<SoundConfig>): void {
  if (next.studioEndpoint !== undefined && next.studioEndpoint !== config.studioEndpoint) studioBridgeVoices = [];
  config = { ...config, ...next };
  if (ctx && state && config.playingNoises && config.noiseLevel && state.current.plan.voice!=='violin') warmTouches(ctx);
  if (roomSend && ctx) {
    roomSend.gain.setTargetAtTime(config.roomWet, ctx.currentTime, 0.04);
  }
}

export function getSoundConfig(): SoundConfig {
  return { ...config };
}

function ensureContext(): AudioContext {
  if (ctx) return ctx;
  const nav = navigator as unknown as { audioSession?: { type: string } };
  if (nav.audioSession) {
    try {
      nav.audioSession.type = 'playback'; // plays even with iPad silent switch on
    } catch {
      // ignore unsupported browsers
    }
  }
  ctx = new AudioContext({ latencyHint: 'interactive' });
  const limiter = new DynamicsCompressorNode(ctx, {
    threshold: -10,
    knee: 12,
    ratio: 3,
    attack: 0.004,
    release: 0.16,
  });
  masterGain = new GainNode(ctx, { gain: 0.92 });
  masterGain.connect(limiter).connect(ctx.destination);

  // Clean small wooden-studio early reflections (high-passed at 220 Hz so bass never muddies)
  const irLen = Math.floor(ctx.sampleRate * 0.42);
  const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
  const taps: [number, number, number][] = [
    [0.009, 0.28, 0.08],
    [0.015, 0.06, 0.25],
    [0.024, 0.18, 0.11],
    [0.036, 0.09, 0.17],
    [0.052, 0.12, 0.09],
    [0.074, 0.07, 0.10],
    [0.105, 0.05, 0.06],
    [0.145, 0.04, 0.04],
  ];
  for (const [sec, l, r] of taps) {
    const i = Math.floor(sec * ctx.sampleRate);
    if (i < irLen) {
      ir.getChannelData(0)[i] += l;
      ir.getChannelData(1)[i] += r;
    }
  }
  // Short warm air tail
  for (let c = 0; c < 2; c++) {
    const data = ir.getChannelData(c);
    let lp = 0;
    for (let i = Math.floor(0.025 * ctx.sampleRate); i < irLen; i++) {
      const env = Math.exp((-12 * i) / irLen) * 0.035;
      lp += (Math.random() * 2 - 1 - lp) * 0.22;
      data[i] += lp * env;
    }
  }

  const hp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 220, Q: 0.7 });
  const conv = new ConvolverNode(ctx, { buffer: ir });
  roomSend = new GainNode(ctx, { gain: config.roomWet });
  roomSend.connect(hp).connect(conv).connect(limiter);
  return ctx;
}

async function ensureVoiceLoaded(voice: LegacyBank): Promise<void> {
  const c = ensureContext();
  if (c.state === 'suspended') await c.resume();
  const bankKey = voice;

  const pending = loadingBanks.get(bankKey);
  if (pending) return pending;

  const job = (async () => {
    if (!manifest) {
      manifest = JSON.parse(new TextDecoder().decode(await sampleBytes('audio/manifest.json'))) as SampleManifest;
    }
    const entries = Object.entries(manifest[bankKey] ?? {});
    await Promise.all(
      entries.map(async ([midiStr, paths]) => {
        const midi = Number(midiStr);
        const rec: { mv?: AudioBuffer; hv?: AudioBuffer } = {};
        for (const layer of ['mv', 'hv'] as const) {
          const rel = paths[layer];
          if (!rel) continue;
          rec[layer] = await c.decodeAudioData(await sampleBytes(rel));
        }
        if (rec.mv || rec.hv) bankBuffers[bankKey].set(midi, rec);
      }),
    );
  })().catch((err) => {
    loadingBanks.delete(bankKey);
    throw err;
  });

  loadingBanks.set(bankKey, job);
  return job;
}

function nearestSample(
  bankKey: LocalVoice,
  midi: number,
  velocity: number,
  asset?: string,
): { buffer: AudioBuffer; rate: number; usedHighOnSoft: boolean } | null {
  if (isSampledGuitar(bankKey)) return { buffer: guitarSample(asset!), rate: 1, usedHighOnSoft: false };
  const map = bankBuffers[bankKey];
  if (!map.size) return null;
  let bestMidi = 60;
  let bestDist = 999;
  for (const k of map.keys()) {
    const d = Math.abs(k - midi);
    if (d < bestDist) {
      bestDist = d;
      bestMidi = k;
    }
  }
  const entry = map.get(bestMidi)!;
  let buffer: AudioBuffer;
  let usedHighOnSoft = false;
  if (velocity < 0.78 && entry.mv) {
    buffer = entry.mv;
  } else if (entry.hv) {
    buffer = entry.hv;
    usedHighOnSoft = velocity < 0.78;
  } else {
    buffer = entry.mv ?? entry.hv!;
  }
  return { buffer, rate: 2 ** ((midi - bestMidi) / 12), usedHighOnSoft };
}

function triggerPluck(
  bankKey: LocalVoice,
  midi: number,
  when: number,
  durSec: number,
  vel: number,
  stringIdx: number,
  how?: Articulation,
  asset?: string,
): void {
  if (!ctx || !masterGain || !roomSend) return;
  const pick = nearestSample(bankKey, midi, vel, asset);
  if (!pick) return;

  // The legacy voices aren't planned per string. Let a new pick damp only
  // its own string, with the same tail as the recorded guitar banks.
  if (stringIdx >= 0) {
    for (const v of activeVoices) {
      if (v.stringIdx === stringIdx && v.endTime > when) {
        v.gain.gain.cancelScheduledValues(when);
        v.gain.gain.setTargetAtTime(0.0001, when, STRING_RELEASE / 5);
        try {
          v.src.stop(when + STRING_RELEASE);
        } catch {
          // already stopped
        }
        v.endTime = when + STRING_RELEASE;
      }
    }
  }

  const src = new AudioBufferSourceNode(ctx, {
    buffer: pick.buffer, playbackRate: pick.rate, detune: tuningCents(asset),
  });
  const filter = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.55 });
  const panner = new StereoPannerNode(ctx, {
    pan: stringIdx >= 0 ? -0.18 + (stringIdx / 5) * 0.36 : 0,
  });
  const gain = new GainNode(ctx, { gain: 0.0001 });

  const finger = bankKey === 'fingerstyle';
  const picked = bankKey === 'picked' || bankKey === 'electric';
  const isViolin = bankKey === 'violin';
  const isLegato = how === 'hammer' || how === 'pull' || how === 'slide';

  // Velocity-coupled acoustic warmth filter (keeps HV and MV layers cohesive across the whole neck)
  let cutoff = isViolin ? 5200 + vel * 4800 : 2500 + vel * 6200;
  if (finger) cutoff = 12500;
  if (bankKey === 'picked') cutoff = 8300;
  if (bankKey === 'electric') cutoff = 4100 + 1500 * vel;
  if (pick.usedHighOnSoft && !isViolin) cutoff *= 0.72;
  if (isLegato && !isViolin) cutoff = Math.min(cutoff, how === 'slide' ? 3600 : 4400);
  filter.frequency.setValueAtTime(Math.min(16000, cutoff), when);

  const level = Math.max(0.08, Math.min(1.0, vel)) * (isLegato && !isViolin ? 0.85 : 1.0);
  const startOffset = isViolin ? 0.025 : isLegato ? (finger ? 0.026 : 0.012) : 0;
  const attack = isViolin ? 0.036 : isLegato ? 0.015 : 0.003;
  const release = isViolin ? 0.095 : finger ? 0.55 : 0.36;
  const stopAt = when + Math.max(0.07, durSec) + release + 0.12;

  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(level, when + attack);
  gain.gain.setValueAtTime(level, when + Math.max(attack + 0.02, durSec));
  gain.gain.setTargetAtTime(0.0001, when + Math.max(attack + 0.02, durSec), isViolin ? .045 : picked && stringIdx >= 0 ? .034 : finger ? .155 : .12);

  src.connect(filter).connect(panner).connect(gain);
  gain.connect(masterGain);
  gain.connect(roomSend);

  src.start(when, Math.min(startOffset, Math.max(0, pick.buffer.duration - 0.15)));
  src.stop(stopAt);

  const now = ctx.currentTime;
  activeVoices = activeVoices.filter((v) => v.endTime > now);
  activeVoices.push({ src, gain, endTime: stopAt, stringIdx });
}

export function clickMetronome(when: number, accent: boolean, listening = false): void {
  if (!ctx || !masterGain) return;
  // A brief, high tick can be picked out of the room during the count-in
  // without putting any fundamentals in the guitar detector's passband.
  const frequency = listening ? (accent ? 2750 : 2300) : (accent ? 1180 : 880);
  const osc = new OscillatorNode(ctx, { type: 'sine', frequency });
  const g = new GainNode(ctx, { gain: 0.0001 });
  if (listening) {
    g.gain.setValueAtTime(.0001, when);
    g.gain.linearRampToValueAtTime(accent ? .115 : .078, when + .003);
  } else g.gain.setValueAtTime(accent ? 0.14 : 0.08, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.042);
  osc.connect(g).connect(masterGain);
  trackSource(osc);
  osc.start(when);
  osc.stop(when + 0.05);
}

function playGuitar(stroke: Stroke, when: number, voice: SampledGuitar | 'connected' = 'connected') {
  const output = voice === 'connected' ? nylonRoom : masterGain;
  if (!ctx || !output || !roomSend) return;
  const now = ctx.currentTime;
  activeVoices = activeVoices.filter(v => v.endTime > now);
  const dry = voice === 'connected' ? undefined : { voice, send: roomSend };
  activeVoices.push(playStroke(ctx, output, stroke, when, dry));
}

/** Chord bed underneath the lead. */
function buildBackingHits(plan: PlayPlan): ScheduledHit[] {
  const level = plan.backingLevel ?? config.backingLevel;
  if (plan.mode === 'lead' || level <= 0.02) return [];
  const guitarVoice = plan.voice === 'violin' || plan.voice === 'studio' || plan.voice === 'connected' ? 'picked' : plan.voice;
  const hits: ScheduledHit[] = [];

  for (const s of plan.spans) {
    if (s.at >= plan.loop[1] - 1e-6 || s.at + s.d <= plan.loop[0] + 1e-6) continue;
    const bassPc = s.chord.bass ?? s.chord.root;
    const bass = 40 + mod12(bassPc - 4); // E2 (40)..D#3 (51)
    const tones = chordTones(s.chord).slice(0, 3);
    const voicing = tones
      .map((pc) => {
        // Place warm mid-register triad between G3 (55) and E4 (64)
        let n = 52 + mod12(pc - 4);
        if (n < 53) n += 12;
        if (n > 65) n -= 12;
        return n;
      })
      .sort((a, b) => a - b);

    const addChord = (offset: number, dur: number, notes: number[], vScale: number) => {
      const at = s.at + offset;
      if (at < plan.loop[0] - 1e-6 || at >= plan.loop[1] - 1e-6 || offset >= s.d) return;
      const assets = isSampledGuitar(guitarVoice)
        ? notes.map(m => guitarAsset(guitarVoice, fingerPosition(m, -1), level * vScale, hits.length))
        : undefined;
      hits.push({
        at, assets,
        run: (when, beatSec) => {
          notes.forEach((m, idx) => {
            const strumDelay = idx * 0.011;
            const dSec = Math.min(dur, s.d - offset) * beatSec;
            const volume = level * vScale * (idx === 0 ? 1 : .90);
            if (plan.voice === 'connected') {
              playGuitar({ start: 0, string: -1, asset: assets![idx], velocity: .67,
                hold: dSec, release: .22, gain: volume }, when + strumDelay);
            } else {
              triggerPluck(guitarVoice, m, when + strumDelay, dSec, volume, -1, undefined, assets?.[idx]);
            }
          });
        },
      });
    };

    // Unhurried warm acoustic thumb + soft brush on downbeat, subtle pulse on beat 3 (or beat 2 in 3/4)
    addChord(0, s.d, [bass, ...voicing], 0.92);
    if (s.d >= 3) {
      const mid = plan.beats === 3 ? 2 : 2;
      addChord(mid, s.d - mid, [voicing[0], voicing[voicing.length - 1]], 0.56);
    }
  }
  return hits;
}

function buildLeadHits(plan: PlayPlan, turn: number): ScheduledHit[] {
  if (plan.mode === 'chords') return [];
  if (plan.mode === 'turns' && turn % 2 === 1) return [];
  const leadVoice = plan.voice === 'studio' ? 'picked' : plan.voice;
  if (leadVoice === 'connected' || isSampledGuitar(leadVoice)) {
    const strokes=connectedStrokes(plan.notes, plan.loop, plan.tempo, leadVoice);
    const hits:ScheduledHit[]=strokes.map(stroke => ({
      at: plan.loop[0] + stroke.start * plan.tempo / 60,
      assets: [stroke.asset],
      run: when => playGuitar(stroke, when, leadVoice),
    }));
    return hits.concat(touchHits(plan,turn,strokes));
  }
  return plan.notes
    .filter((n) => n.at >= plan.loop[0] - 1e-6 && n.at < plan.loop[1] - 1e-6)
    .map((n) => ({
      at: n.at,
      run: (when, beatSec) => {
        const durBeats = Math.min(n.d + (n.ring ? 1.4 : .15), plan.loop[1] - n.at + 0.6);
        const durSec = durBeats * beatSec;
        const baseVel = (n.vel ?? 0.74) / (n.spots.length > 2 ? 1.18 : n.spots.length === 2 ? 1.08 : 1.0);
        n.spots.forEach((spot, idx) => {
          const microRoll = idx * 0.008;
          triggerPluck(
            leadVoice,
            pitch(spot),
            when + microRoll,
            durSec,
            baseVel * (spot.s < 2 ? 0.85 : 1),
            leadVoice === 'violin' ? -1 : spot.s,
            n.how,
          );
        });
      },
    }));
}

function touchHits(plan:PlayPlan, turn:number, planned?:Stroke[]):ScheduledHit[]{
  if(plan.voice==='violin' || studioMode(plan,turn).mode==='chords') return [];
  const voice=isSampledGuitar(plan.voice)?plan.voice:'connected';
  const strokes=planned ?? connectedStrokes(plan.notes,plan.loop,plan.tempo,voice);
  const beat=60/plan.tempo;
  const touches=playingTouches(strokes,(plan.loop[1]-plan.loop[0])*beat,turn);
  if(config.playingNoises && config.noiseLevel && touches.length) warmTouches(ensureContext());
  return touches.map(t=>({
    at:plan.loop[0]+t.time/beat,
    run(when){
      if(!config.playingNoises || !ctx || !masterGain) return;
      const source=playTouch(ctx,masterGain,t,when,config.noiseLevel*(voice==='fingerstyle' ? .72 : 1));
      if(source) trackSource(source);
    }
  }));
}

function collectHits(plan: PlayPlan, turn: number): ScheduledHit[] {
  return [...buildBackingHits(plan), ...buildLeadHits(plan, turn)].sort((a, b) => a.at - b.at);
}

/** A memory hit alone cannot confirm that an offline copy exists. */
async function tryStudioRender(plan: PlayPlan, requireSaved = false): Promise<AudioBuffer | null> {
  const bridgeVoice = plan.voice === 'violin' ? 'violin' : 'guitar';
  const url = config.studioEndpoint.trim().replace(/\/$/, '');
  if (!url || (plan.voice !== 'studio' && plan.voice !== 'violin')) return null;
  let profile = latestProfiles.get(url);
  try { profile ??= localStorage.getItem('stringwork.profile:' + url) ?? undefined; } catch { /* memory only */ }
  const payload = {
    voice: bridgeVoice,
    mode: plan.mode,
    tempo: plan.tempo,
    beats: plan.beats,
    loop: plan.loop,
    backingLevel: plan.backingLevel ?? config.backingLevel,
    notes: plan.notes,
    spans: plan.spans,
  };
  const key = JSON.stringify([url, profile, payload]);
  const memHit = studioCache.get(key);
  if (memHit && !requireSaved) return memHit;

  const c = ensureContext();
  const idbHit = await idbGetBytes(key).catch(() => null);
  if (idbHit) {
    const buf = memHit ?? await c.decodeAudioData(idbHit.slice(0));
    rememberRender(key, buf);
    return buf;
  }

  if (studioBridgeVoices.length && !studioBridgeVoices.includes(bridgeVoice)) return null;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.studioToken.trim()) headers.Authorization = `Bearer ${config.studioToken.trim()}`;

  const res = await fetch(url + '/render', {
    signal: AbortSignal.timeout(30000),
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Studio bridge returned ${res.status}`);
  const rawBytes = await res.arrayBuffer();
  const buf = await c.decodeAudioData(rawBytes.slice(0));
  const saved = await idbPutBytes(key, rawBytes).catch(() => false);
  rememberRender(key, buf);
  return requireSaved && !saved ? null : buf;
}

/** Pre-render and cache a phrase into iPad IndexedDB so it plays offline with studio tone. */
export async function cacheStudioPlan(plan: PlayPlan): Promise<boolean> {
  try {
    const buf = await tryStudioRender(plan, true);
    return buf !== null;
  } catch {
    return false;
  }
}

function trackSource(source: AudioBufferSourceNode | OscillatorNode) {
  playingSources.add(source);
  source.onended = () => playingSources.delete(source);
}

function studioMode(plan: PlayPlan, turn: number): PlayPlan {
  return plan.mode === 'turns' ? { ...plan, mode: turn % 2 ? 'chords' : 'both' } : plan;
}

function wantsStudio(voice: VoiceId) {
  return voice === 'studio' || (voice === 'violin' && !!config.studioEndpoint);
}

async function prepareHits(plan: PlayPlan, turn: number): Promise<ScheduledHit[]> {
  const c = ensureContext();
  if (wantsStudio(plan.voice)) {
    const take = studioMode(plan, turn);
    const violinOnly = plan.voice === 'violin' && !studioBridgeVoices.includes('guitar');
    const backing = violinOnly ? buildBackingHits(plan) : [];
    if (violinOnly) {
      if (take.mode !== 'chords' && plan.notes.some(n => n.at >= plan.loop[0] && n.at < plan.loop[1] &&
          (n.spots.some(s => pitch(s) < 55) || n.spots.length > 4))) {
        throw new Error('This passage goes outside the violin range. Choose guitar or a higher line.');
      }
      await loadGuitarNotes(c, backing.flatMap(h => h.assets ?? []));
      if (take.mode === 'chords') return backing;
    }
    const buffer = await tryStudioRender(violinOnly ? {...take, mode:'lead'} : take).catch(() => null);
    if (!buffer) throw new Error('Studio take unavailable. Connect the Mac or choose a local voice in Sound.');
    return [{ at: plan.loop[0], run(when, beatSec) {
      const source = new AudioBufferSourceNode(c, {buffer});
      source.connect(masterGain!);
      trackSource(source);
      // Use exactly the written number of beats. Codec padding must never set the tempo.
      source.start(when, 0, (plan.loop[1] - plan.loop[0]) * beatSec);
    } }, ...backing, ...touchHits(plan,turn)];
  }
  const hits = collectHits(plan, turn);
  const samples = loadGuitarNotes(c, hits.flatMap(h => h.assets ?? []));
  if (plan.voice === 'connected') {
    roomLoading ??= connectedRoom(c, masterGain!).then(room => { nylonRoom = room; })
      .catch(error => { roomLoading = undefined; throw error; });
    await Promise.all([samples, roomLoading]);
  } else {
    await samples;
    if (plan.voice !== 'studio' && !isSampledGuitar(plan.voice)) await ensureVoiceLoaded(plan.voice);
  }
  return hits;
}

function pass(plan: PlayPlan, turn: number, hits: ScheduledHit[], start: number): Pass {
  const duration = (plan.loop[1] - plan.loop[0]) * 60 / plan.tempo;
  if (!(duration > 0 && Number.isFinite(duration))) throw new Error('Choose a valid loop and tempo.');
  return { plan, turn, hits, start, end: start + duration, idx: 0 };
}

// Render the next tempo while the current one plays. The tab and BPM still
// belong to the current pass until the next downbeat reaches the speakers.
async function queueNext(player: Transport) {
  const prev = player.current;
  const turn = prev.turn + 1;
  try {
    const plan = player.options.planAt ? player.options.planAt(turn) : prev.plan;
    if (!plan) { player.next = null; return; }
    const hits = await prepareHits(plan, turn);
    if (player !== state || player.current !== prev) return;
    player.next = pass(plan, turn, hits, Math.max(prev.end, ctx!.currentTime + 0.015));
  } catch (error) {
    player.error = error instanceof Error ? error.message : 'Next take unavailable.';
    player.next = null;
  }
}

// A blocked resume may remain pending indefinitely. Return control to the
// player so the next tap can resume the same context inside a user gesture.
export class AudioLocked extends Error {}

export async function resumeAudio(c: AudioContext) {
  const active = () => c.state === 'running';
  if (active()) return;
  const locked = new AudioLocked('Tap Play to start the sound.');
  let timeout = 0;
  try {
    await Promise.race([
      c.resume(),
      new Promise<never>((_, reject) => { timeout = window.setTimeout(() => reject(locked), 420); }),
    ]);
    if (!active()) throw locked;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotAllowedError') throw locked;
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/** Fetch only the local guitar notes. No studio renders or audible sources. */
export async function warmGuitar(plan: PlayPlan): Promise<void> {
  if (plan.voice !== 'connected' && !isSampledGuitar(plan.voice)) return;
  await prepareHits(plan, 0);
}

export async function startPlayback(plan: PlayPlan, options: PlaybackOptions = {}): Promise<void> {
  stopPlayback();
  const seq = playSeq;
  loading = true;
  try {
    const c = ensureContext();
    await resumeAudio(c);
    if (seq !== playSeq) return;
    const hits = await prepareHits(plan, 0);
    if (seq !== playSeq) return;
    const count = plan.countIn || plan.mode === 'turns' || plan.mode === 'chords' ? plan.beats : 0;
    const start = c.currentTime + .07;
    for (let i = 0; i < count; i++) clickMetronome(start + i * 60 / plan.tempo, i === 0);
    state = {current: pass(plan, 0, hits, start + count * 60 / plan.tempo), options};
    options.onPass?.(0);
    void queueNext(state);
    timerId = window.setInterval(pumpScheduler, 28);
    pumpScheduler();
  } catch (error) {
    if (seq === playSeq) { stopPlayback(); throw error; }
  } finally {
    if (seq === playSeq) loading = false;
  }
}

function schedule(p: Pass, c: AudioContext) {
  const beat = 60 / p.plan.tempo;
  while (p.idx < p.hits.length) {
    const hit = p.hits[p.idx];
    const when = p.start + (hit.at - p.plan.loop[0]) * beat;
    if (when > c.currentTime + .22) break;
    if (when > c.currentTime - .1) hit.run(Math.max(when, c.currentTime), beat);
    p.idx++;
  }
}

function pumpScheduler() {
  if (!state || !ctx) return;
  const player = state;
  const now = ctx.currentTime - (ctx.outputLatency || 0);
  try {
    schedule(player.current, ctx);
    if (player.next) schedule(player.next, ctx);
    if (now < player.current.end) return;
    if (player.next === null) {
      stopPlayback();
      player.options.onEnd?.(player.error);
    } else if (player.next && now >= player.next.start) {
      player.current = player.next;
      player.next = undefined;
      player.options.onPass?.(player.current.turn);
      if (state === player) void queueNext(player);
    }
  } catch (error) {
    stopPlayback();
    player.options.onEnd?.(error instanceof Error ? error.message : 'Playback stopped.');
  }
}

export function stopPlayback(): void {
  playSeq++;
  loading = false;
  clearInterval(timerId);
  timerId = 0;
  state = null;
  trimGuitarNotes();
  for (const node of playingSources) node.stop();
  playingSources.clear();
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const v of activeVoices) {
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setTargetAtTime(0.0001, now, 0.009);
    v.src.stop(now + .045);
  }
  activeVoices = [];
}

export function isPlaying(): boolean {
  return loading || state !== null;
}

export function awaitingGesture(): boolean {
  return loading && ctx?.state === 'suspended';
}

export function currentBeat(): number | null {
  if (!state || !ctx) return null;
  const p = state.current;
  const now = ctx.currentTime - (ctx.outputLatency || 0);
  if (now < p.start || now >= p.end) return null;
  return p.plan.loop[0] + (now - p.start) * p.plan.tempo / 60;
}

export function isPlayerTurn(): boolean {
  const p = state?.current;
  return !!p && (p.plan.mode === 'chords' || (p.plan.mode === 'turns' && p.turn % 2 === 1));
}

export async function previewNote(note: NoteEvent, voice: VoiceId): Promise<void> {
  stopPlayback();
  const seq = playSeq;
  const c = ensureContext();
  if (c.state === 'suspended') await c.resume();
  const hits = await prepareHits({
    notes: [{ ...note, at: 0, d: .9 }], spans: [], mode: 'lead', tempo: 60, beats: 4, loop: [0, 1.5], voice
  }, 0);
  if (seq === playSeq) for (const h of hits) h.run(c.currentTime + .02 + h.at, 1);
}

export function getAudioContext(): AudioContext {
  return ensureContext();
}

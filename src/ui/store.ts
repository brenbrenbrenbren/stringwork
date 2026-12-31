import type { AppPreferences, FootswitchMap, SoundConfig } from '../core/types';
import { playerFor } from '../core/players';
import { STARTER_REPERTOIRE } from '../core/repertoire';
import { describeLick, updateTasteWeights } from '../core/taste';

const STORAGE_KEY = 'stringwork.prefs.v1';

export const DEFAULT_FOOTSWITCH: FootswitchMap = {
  play: 'PageDown',
  slower: 'PageUp',
  faster: 'ArrowUp',
  clean: 'c',
  miss: 'x',
  loop: 'l',
  record: 'r',
  earToggle: 'e',
};

export const DEFAULT_SOUND: SoundConfig = {
  voice: 'connected',
  voiceVersion: 2,
  studioEndpoint: '',
  studioToken: '',
  backingLevel: 0.32,
  roomWet: 0.09,
  playingNoises: true,
  noiseLevel: .35,
};

// Migrate the former default once. An explicit choice of Picked nylon after
// the update, or an existing choice of any other voice, survives a reload.
function restoreSound(saved: Partial<SoundConfig> | undefined, base: SoundConfig): SoundConfig {
  const sound = { ...base, ...saved, voiceVersion: DEFAULT_SOUND.voiceVersion };
  if (!saved?.voiceVersion && saved?.voice === 'picked') sound.voice = DEFAULT_SOUND.voice;
  return sound;
}

export function defaultPreferences(): AppPreferences {
  return {
    homeTonic: 9, // A major home key
    acousticDefault: true,
    rampStart: 50,
    sound: { ...DEFAULT_SOUND },
    footswitch: { ...DEFAULT_FOOTSWITCH },
    tasteWeights: {},
    tasteCount: 0,
    freshVariations: false,
    swipes: [],
    progress: {},
    customLicks: [],
    routines: [],
  };
}

function restoreTaste(data: Partial<AppPreferences>) {
  const swipes = Array.isArray(data.swipes) ? data.swipes : [];
  const weights = data.tasteWeights ?? {};
  // Older ratings only tracked hand-written tags. Fill in missing dimensions
  // once, leaving existing scores and an explicit reset (count 0) alone.
  let inferred = {};
  if (data.tasteCount === undefined && swipes.length && Object.keys(weights).length) {
    const catalog = [...STARTER_REPERTOIRE, ...(Array.isArray(data.customLicks) ? data.customLicks : [])];
    for (const swipe of swipes) {
      const line = catalog.find(l => l.id === swipe.id);
      if (line) inferred = updateTasteWeights(inferred, describeLick(line).features, swipe.verdict, swipe.listenedSec);
    }
  }
  const count=data.tasteCount ?? swipes.filter(s=>s.verdict!=='later').length;
  // Only infer player names from the ratings still active after a reset.
  if (data.tasteCount !== undefined && count && !Object.keys(weights).some(k=>k.startsWith('player:'))) {
    for (const swipe of swipes.filter(s=>s.verdict!=='later').slice(-count)) {
      const player=playerFor(swipe.id);
      if (player) inferred=updateTasteWeights(inferred,['player:'+player.name],swipe.verdict,swipe.listenedSec);
    }
  }
  return {
    swipes,
    tasteWeights: { ...inferred, ...weights },
    tasteCount: count,
  };
}

export function loadPreferences(audition = false): AppPreferences {
  const base = defaultPreferences();
  if (audition) base.sound.voice = 'fingerstyle';
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      ...base,
      ...parsed,
      sound: restoreSound(parsed.sound, base.sound),
      footswitch: { ...base.footswitch, ...(parsed.footswitch ?? {}) },
      ...restoreTaste(parsed),
      progress: parsed.progress ?? {},
      customLicks: Array.isArray(parsed.customLicks) ? parsed.customLicks : [],
      routines: Array.isArray(parsed.routines) ? parsed.routines : [],
    };
  } catch {
    return base;
  }
}

export function savePreferences(prefs: AppPreferences): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

export function exportPrivateBackup(prefs: AppPreferences): string {
  const sound = { ...prefs.sound, studioEndpoint: '', studioToken: '' };
  return JSON.stringify({ exportedAt: new Date().toISOString(), app: 'stringwork', data: { ...prefs, sound } }, null, 2);
}

export function importPrivateBackup(jsonText: string): AppPreferences {
  const parsed = JSON.parse(jsonText) as { app?: unknown; format?: unknown; data?: Partial<AppPreferences> } & Partial<AppPreferences>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid backup file.');
  const data = parsed.data !== undefined ? parsed.data : parsed;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid backup file.');
  const recognized = parsed.app === 'stringwork' || ['homeTonic', 'progress', 'swipes', 'sound', 'customLicks', 'tasteWeights']
    .some((k) => k in data);
  if (parsed.format === 'stringwork-discover-1' || !recognized) throw new Error('Invalid backup file.');
  const base = defaultPreferences();
  return {
    ...base,
    ...data,
    ...restoreTaste(data),
    sound: { ...restoreSound(data.sound, base.sound), studioEndpoint: '', studioToken: '' },
    footswitch: { ...base.footswitch, ...(data.footswitch ?? {}) },
    progress: data.progress && typeof data.progress === 'object' && !Array.isArray(data.progress) ? data.progress : {},
    customLicks: Array.isArray(data.customLicks) ? data.customLicks : [],
    routines: Array.isArray(data.routines) ? data.routines : [],
  };
}

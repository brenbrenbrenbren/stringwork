import type { AppPreferences, FootswitchMap, SoundConfig } from '../core/types';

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
  voice: 'picked',
  studioEndpoint: '',
  studioToken: '',
  backingLevel: 0.32,
  roomWet: 0.09,
};

export function defaultPreferences(): AppPreferences {
  return {
    homeTonic: 9, // A major home key
    acousticDefault: true,
    rampStart: 50,
    sound: { ...DEFAULT_SOUND },
    footswitch: { ...DEFAULT_FOOTSWITCH },
    tasteWeights: {},
    swipes: [],
    progress: {},
    customLicks: [],
    routines: [],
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
      sound: { ...base.sound, ...(parsed.sound ?? {}) },
      footswitch: { ...base.footswitch, ...(parsed.footswitch ?? {}) },
      tasteWeights: parsed.tasteWeights ?? {},
      swipes: Array.isArray(parsed.swipes) ? parsed.swipes : [],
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
  const parsed = JSON.parse(jsonText) as { data?: Partial<AppPreferences> } & Partial<AppPreferences>;
  const data = parsed.data ?? parsed;
  const base = defaultPreferences();
  return {
    ...base,
    ...data,
    sound: { ...base.sound, ...(data.sound ?? {}), studioEndpoint: '', studioToken: '' },
    footswitch: { ...base.footswitch, ...(data.footswitch ?? {}) },
  };
}

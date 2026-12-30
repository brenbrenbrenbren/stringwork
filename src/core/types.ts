export interface Key {
  tonic: number; // 0 = C ... 9 = A ... 11 = B
  minor: boolean;
}

export interface Chord {
  root: number;
  quality: string;
  bass: number | null;
}

export interface Span {
  at: number; // beat offset from start
  d: number; // duration in beats
  chord: Chord;
}

export interface Spot {
  /** 0 = low E (40), 1 = A (45), 2 = D (50), 3 = G (55), 4 = B (59), 5 = high e (64) */
  s: number;
  f: number;
}

export type Articulation = 'hammer' | 'pull' | 'slide';

export interface NoteEvent {
  at: number; // beats from start of piece
  d: number; // duration in beats
  spots: Spot[];
  how?: Articulation;
  scoop?: number; // slide in from below (frets)
  bend?: number; // electric mode only; acoustic mode uses 0 bends
  ring?: boolean; // let ring past duration across strings
  vel?: number; // 0.3..1.0 musical dynamic accent
  offsetMs?: number; // performance timing relative to the written beat
  releaseOffsetMs?: number; // shorten or hold the note without moving the next beat
}

export interface Bar {
  seed: number;
  notes: NoteEvent[];
  kept?: boolean;
  style?: LineStyle;
}

export type FingerSkill = 'arpeggio' | 'scale' | 'skip' | 'approach' | 'chromatic';
export type LineStyle = 'mix' | 'sixths' | 'thirds' | 'steel' | 'melody' | 'open' | 'fiddle' | FingerSkill;
export type VoiceId = 'connected' | 'picked' | 'electric' | 'fingerstyle' | 'steel' | 'nylon' | 'violin' | 'studio';
export type LengthClass = 'short' | 'long' | 'solo';
export type PlayMode = 'both' | 'turns' | 'lead' | 'chords';

export interface Wish {
  style: LineStyle;
  busy: 1 | 2 | 3; // 1 = sparse, 2 = balanced, 3 = flowing/busy
  where: 'low' | 'middle' | 'high';
  acoustic: boolean;
  room: boolean; // leave breathing room for a singer
}

export interface Lick {
  id: string;
  title: string;
  subtitle: string;
  touchstone: string;
  teaches: string;
  length: LengthClass;
  defaultVoice: 'steel' | 'violin';
  key: Key;
  beats: 3 | 4;
  tempo: number;
  chords: Chord[][];
  bars: Bar[];
  wish: Wish;
  skills: string[];
  features: string[];
  custom?: boolean;
  createdAt?: number;
}

export type SwipeVerdict = 'like' | 'pass' | 'favourite' | 'later';

export interface SwipeRecord {
  id: string;
  verdict: SwipeVerdict;
  at: number;
  listenedSec: number;
  features: string[];
}

export interface KeyMastery {
  shift: number; // semitones from piece's stored key (e.g. 0, +5, -2)
  tempoPct: number; // 40..130
  streak: number; // consecutive clean reps at current tempo
  cleanAtTarget: boolean; // reached >=95% clean 3x
  lastPracticed: number;
}

export interface LickProgress {
  lickId: string;
  shelf: 'repertoire' | 'favourite' | 'later' | 'practice';
  keys: KeyMastery[];
  dueAt: number;
  totalReps: number;
  updatedAt: number;
}

export interface RoutineStep {
  label: string;
  kind: 'ear' | 'fingers' | 'repertoire' | 'discover' | 'transpose';
  style?: LineStyle;
  chords?: string;
  minutes: number;
  tempoPct?: number;
  earFirst?: boolean;
  keyShift?: number;
  note: string;
}

export interface PracticeRoutine {
  id: string;
  name: string;
  description: string;
  steps: RoutineStep[];
  createdAt: number;
}

export interface FootswitchMap {
  play: string;
  slower: string;
  faster: string;
  clean: string;
  miss: string;
  loop: string;
  record: string;
  earToggle: string;
}

export interface SoundConfig {
  voice: VoiceId;
  voiceVersion?: number;
  studioEndpoint: string;
  studioToken: string;
  playingNoises: boolean;
  noiseLevel: number;
  backingLevel: number; // 0..1
  roomWet: number; // 0..0.25
}

export interface AppPreferences {
  listenLog?: {at:number;clean:boolean;tags:string[]}[];
  homeTonic: number; // persistent global key tonic (default 9 = A)
  acousticDefault: boolean;
  rampStart: number;
  sound: SoundConfig;
  footswitch: FootswitchMap;
  tasteWeights: Record<string, number>;
  tasteCount: number; // ratings since the latest taste reset
  freshVariations: boolean;
  swipes: SwipeRecord[];
  progress: Record<string, LickProgress>;
  customLicks: Lick[];
  routines: PracticeRoutine[];
}

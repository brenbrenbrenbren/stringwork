import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/500.css';
import './styles.css';
import { likedLines, dailySession } from './core/session';
import { shareChoices, mergeChoices } from './core/transfer';
import { playerFor } from './core/players';
import { playerDirectory, styleStory } from './ui/players';
import { PATTERNS, patternId, patternInfo } from './core/patterns';
import { patternPanel } from './ui/patterns';

import { hasHarmony, melodyBars, practicePass, type PracticeRun } from './core/practice';
import * as engine from './audio/engine';
import * as recorder from './audio/recorder';
import { PICKED_RUN, STARTER_REPERTOIRE } from './core/repertoire';
import { afterDays, certifiedKeys, midnight, reviewShelf } from './core/reviews';
import {
  createProgress,
  isFullyMastered,
  rankDiscoverFeed,
  recordPracticeRep,
  describeLick,
  tasteSummary,
  traitName,
  updateTasteWeights,
} from './core/taste';
import {
  MASTERY_SHIFTS,
  guessKey,
  keyName,
  mod12,
  noteName,
  noteRole,
  pitch,
  readChords,
  shortestShift,
  spanAt,
  spansOf,
  transposeKey,
  writeChords,
} from './core/theory';
import type {
  AppPreferences,
  Lick,
  LineStyle,
  NoteEvent,
  PlayMode,
  PracticeRoutine,
  SwipeVerdict,
  VoiceId,
} from './core/types';
import { interpretPlainRequest, nudgeNote, shiftNoteStrings, transposeLickToTonic, writeBars } from './core/writer';
import { exportPrivateBackup, importPrivateBackup, loadPreferences, savePreferences } from './ui/store';
import { openLineEditor } from './ui/bring';
import { icon, swipeControls, wireCardSwipe } from './ui/discover';
import { esc } from './ui/html';
import { mountOffline } from './ui/offline';
import { shelfView } from './ui/shelf';
import { latestTake, openTakes, recordPanel, refreshTakeIndex, takeButton } from './ui/takes';
import { profile, summary } from './audio/calibration';
import { listenStory, logListen } from './ui/listen-history';
import { Listener } from './audio/listen';
import { targets, type Verdict } from './audio/judge';
import { TabSheet } from './ui/tab';

type View = 'discover' | 'practice' | 'write';
type DiscoverFilter = 'for-you' | 'runs' | 'fiddle' | 'solos' | 'speed' | 'later' | 'repertoire';

const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document): T => root.querySelector<T>(sel)!;

// Public deployments use redistributable guitar banks only. The plugin host
// is private to the local app and is never contacted by a hosted copy.
const localApp = location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  || location.protocol === 'http:' && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|.*\.local$)/.test(location.hostname);
function availableVoices(settings: AppPreferences) {
  if (!localApp) {
    settings.sound.studioEndpoint = '';
    settings.sound.studioToken = '';
  }
  if (!['connected', 'picked', 'fingerstyle', 'electric'].includes(settings.sound.voice)
      && !(settings.sound.studioEndpoint && ['studio','violin'].includes(settings.sound.voice))) {
    settings.sound.voice = 'connected';
  }
}
const bovoPlayer = localApp && location.protocol === 'http:' && location.hash === '#bovo';
const audition = location.hash === '#listen';
const melodyExample = location.hash === '#melody';
const connectedExample = location.hash === '#connected';
const example = audition || melodyExample || connectedExample;
let prefs: AppPreferences = loadPreferences(audition);
availableVoices(prefs);
if (bovoPlayer) {
  prefs.sound.studioEndpoint = location.origin;
  prefs.sound.studioToken = '';
  prefs.sound.voice = 'violin';
}
engine.setSoundConfig(prefs.sound);

const initialHash = window.location.hash.replace('#', '');
let view: View = example ? 'practice' : initialHash === 'practice' || initialHash === 'write' ? initialHash : 'discover';
let discoverFilter: DiscoverFilter = initialHash === 'repertoire' || initialHash === 'offline' || (!initialHash && reviews().due.length)
  ? 'repertoire' : 'for-you';
let shelfDay = 0;
let dayTimer = 0;
let cardSpeedPct = 100;
let cardBacking = false;
let replayReviewed = false;
let skipped = new Set<string>();
let undoSwipe: (() => void) | undefined;
let moreLines: Lick[] = [];
let cardListenStart = 0;
let cardHeardSec = 0;
let waitingForTap = false;
let startWhenVisible = false;
let audioRequest = 0;
let warmTimer = 0;

// Active Practice state
let practiceSource = connectedExample ? PICKED_RUN : audition || melodyExample
  ? STARTER_REPERTOIRE.find(l => l.id === 'singing-sixths-open-voice-leading')!
  : STARTER_REPERTOIRE[0];
let practiceLick: Lick = transposeLickToTonic(structuredClone(practiceSource), prefs.homeTonic);
let practiceOriginId: string = practiceSource.id;
let practiceBaseKey = practiceSource.key;
let practiceSpeedPct = audition || connectedExample ? 100 : melodyExample ? 75 : 80;
let ramp = false;
let autoNext = false;
// Freeze today's order for the run. Each grade changes the live shelf.
let reviewQueue: Lick[] | undefined;
let sessionMix: PlayMode | undefined;
let passNumber = 1;
let practiceMode: PlayMode = example ? 'lead' : 'both';
// Temporary listening choice for one piece. The original mix, tab, edits and
// saved repertoire stay intact. Chord backing can be opted into independently.
let melody: { id: string; mode: PlayMode } | undefined = melodyExample
  ? { id: practiceSource.id, mode: 'lead' } : undefined;
let practiceVoice: VoiceId = audition ? 'fingerstyle' : example ? 'connected' : prefs.sound.voice;
let earFirst = false;
let loopBars: [number, number] | null = null;
let selectedBar: number | null = null;
let selectedNote: NoteEvent | null = null;
let activeRoutine: { routine: PracticeRoutine; stepIndex: number } | null = null;
let playingTake: string | null = null;

// Write / Ask state
let writePromptText = '';
let writeStyle: LineStyle = 'mix';
let writeBusy: 1 | 2 | 3 = 2;
let writeBeats: 3 | 4 = 4;
let writeAcoustic = prefs.acousticDefault;
let draftSource = STARTER_REPERTOIRE[0];
let draftLick: Lick = transposeLickToTonic(structuredClone(draftSource), prefs.homeTonic);
let writeChordText = writeChords(draftLick.chords, draftLick.key);

let activeSheet: TabSheet | null = null;
let toastTimer = 0;

function persist(): void {
  if (!savePreferences(prefs)) toast('Storage unavailable. Export a private backup before closing this tab.');
}

function toast(msg: string): void {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('on'), 2800);
}

function allCatalog(): Lick[] {
  return [...prefs.customLicks, ...STARTER_REPERTOIRE,
    ...PATTERNS.filter(l=>prefs.progress[l.id]?.shelf==='repertoire')];
}

function reviews() {
  return reviewShelf(allCatalog(), prefs.progress);
}

function leaveSet() {
  if (sessionMix) practiceMode=sessionMix;
  sessionMix=undefined;
  autoNext = false;
  reviewQueue = undefined;
}

function showDiscovery(filter: DiscoverFilter) {
  stopAllAudio();
  leaveSet();
  view = 'discover';
  cardHeardSec = 0;
  discoverFilter = filter;
  undoSwipe = undefined;
  renderShell();
  window.scrollTo(0, 0);
}

function finishReviews() {
  if (sessionMix) {
    showDiscovery('repertoire');
    toast('Daily session complete.');
    return;
  }
  showDiscovery('repertoire');
  const remaining = reviews().due.length;
  toast(remaining ? `Run finished · ${remaining} still due` : 'All caught up for today.');
}

function melodyActive(line: Lick): boolean {
  return melody?.id === line.id && hasHarmony(line.bars);
}

function playingBars(line: Lick) {
  return melodyActive(line) ? melodyBars(line.bars) : line.bars;
}

function melodyButton(line: Lick): string {
  if (!hasHarmony(line.bars)) return '';
  const solo = melodyActive(line);
  const hint = solo ? 'Restore all notes and fingerings' : 'Hear and see only the highest note at each attack';
  return `<button data-act="toggle-melody" class="melody-switch${solo ? ' isolated' : ''}"
    title="${hint}">${solo ? 'Add harmony' : 'Melody only'}</button>`;
}

function activePracticeMix(): PlayMode {
  return melodyActive(practiceLick) ? melody!.mode : practiceMode;
}

function hasCardBacking(line: Lick): boolean {
  return melodyActive(line) ? melody!.mode === 'both' : cardBacking;
}

function voiceLabel(v: VoiceId): string {
  if (v === 'connected') return 'Connected nylon';
  if (v === 'picked') return 'Picked nylon';
  if (v === 'electric') return 'Clean electric';
  if (v === 'fingerstyle') return 'Fingerstyle';
  if (v === 'studio') return 'Studio guitar';
  if (v === 'violin' && bovoPlayer) return 'Bovo violin';
  if (v === 'violin') return prefs.sound.studioEndpoint ? 'Studio violin' : 'Solo violin';
  return v === 'steel' ? 'Steel guitar' : 'Nylon guitar';
}

function selectedVoice(): VoiceId {
  if (view === 'practice') return practiceVoice;
  return prefs.sound.voice;
}

function refreshSoundLabel() {
  const button = document.querySelector('.sound-btn');
  if (button) button.innerHTML = '<span class="sound-dot"></span>' + esc(voiceLabel(selectedVoice()));
}

function resetRun() {
  if (ramp) practiceSpeedPct = prefs.rampStart;
  passNumber = 1;
  refreshTempo();
}

function stopAllAudio(): void {
  closeListening();
  audioRequest++;
  clearTimeout(warmTimer);
  if (cardListenStart) {
    cardHeardSec += (Date.now() - cardListenStart) / 1000;
    cardListenStart = 0;
  }
  engine.stopPlayback();
  resetRun();
  recorder.stopTakePlayback();
  if (playingTake) showTakeStage(null);
  document.body.classList.remove('player-turn');
}

function currentLickForPlayback(): { lick: Lick; tempo: number; loop: [number, number]; mode: PlayMode; voice: VoiceId } {
  if (view === 'discover') {
    const feed = getDiscoverCards();
    const card = feed[0]?.lick ?? STARTER_REPERTOIRE[0];
    const transposed = transposeLickToTonic(card, prefs.homeTonic);
    const voice = selectedVoice();
    return {
      lick: transposed,
      tempo: (transposed.tempo * cardSpeedPct) / 100,
      loop: [0, transposed.chords.length * transposed.beats],
      mode: hasCardBacking(transposed) ? 'both' : 'lead',
      voice,
    };
  }
  if (view === 'write') {
    return {
      lick: draftLick,
      tempo: draftLick.tempo,
      loop: [0, draftLick.chords.length * draftLick.beats],
      mode: melodyActive(draftLick) ? 'lead' : 'both',
      voice: selectedVoice(),
    };
  }
  return {
    lick: practiceLick,
    tempo: (practiceLick.tempo * practiceSpeedPct) / 100,
    loop: loopBars
      ? [loopBars[0] * practiceLick.beats, loopBars[1] * practiceLick.beats]
      : [0, practiceLick.chords.length * practiceLick.beats],
    mode: activePracticeMix(),
    voice: practiceVoice,
  };
}

function makePlan() {
  const ctx = currentLickForPlayback();
  const notes = playingBars(ctx.lick).flatMap((b) => b.notes);
  const spans = spansOf(ctx.lick.chords, ctx.lick.beats);
  return {
    notes,
    spans,
    beats: ctx.lick.beats,
    loop: ctx.loop,
    tempo: ctx.tempo,
    mode: ctx.mode,
    voice: ctx.voice,
    backingLevel: sessionMix && view==='practice' ? prefs.sound.backingLevel * .6 : undefined,
  };
}

function fitsViolin(lick: Lick): boolean {
  const line = transposeLickToTonic(lick, prefs.homeTonic);
  return playingBars(line).every(bar => bar.notes.every(note =>
    note.spots.length <= 4 && note.spots.every(spot => pitch(spot) >= 55)));
}

function practiceList(): Lick[] {
  const info = patternInfo(practiceOriginId);
  if (info) return PATTERNS.filter(l => {
    const other = patternInfo(l.id)!;
    return other.mode === info.mode && other.pos === info.pos && (other.line!==9 || info.line===9);
  });
  const verdicts = new Map(prefs.swipes.map(s => [s.id, s.verdict]));
  const catalog = allCatalog().filter(l => {
    if (l.id === practiceOriginId) return true;
    if (practiceVoice === 'violin' && !fitsViolin(l)) return false;
    const shelf = prefs.progress[l.id]?.shelf;
    return shelf !== 'later' && (shelf === 'repertoire' || shelf === 'favourite' || verdicts.get(l.id) !== 'pass');
  });
  const saved = catalog.filter(l => ['repertoire','favourite'].includes(prefs.progress[l.id]?.shelf));
  const pool = saved.length >= 2 && saved.some(l => l.id === practiceOriginId) ? saved : catalog;
  return pool.some(l => l.id === practiceOriginId) ? pool : [practiceLick, ...pool];
}

function savePracticeEdit() {
  recorder.stopRecording();
  // Keep the original fingering available when editing a starter or a transposition.
  if (!practiceLick.custom || practiceLick.key.tonic !== practiceBaseKey.tonic) {
    if (reviewQueue) leaveSet();
    practiceOriginId = practiceLick.id = 'edit-' + Date.now().toString(36);
    practiceLick.title = practiceLick.title.slice(0, 110) + ' · edit';
    practiceLick.custom = true;
    practiceLick.createdAt = Date.now();
    practiceBaseKey = practiceLick.key;
    prefs.progress[practiceOriginId] = createProgress(practiceOriginId, 'repertoire');
    toast('Saved a separate copy in your repertoire.');
  }
  practiceSource = structuredClone(practiceLick);
  const index = prefs.customLicks.findIndex(l => l.id === practiceOriginId);
  if (index === -1) prefs.customLicks.unshift(practiceSource);
  else prefs.customLicks[index] = practiceSource;
  if (draftLick.id === practiceOriginId) {
    draftSource = practiceSource;
    draftLick = structuredClone(practiceSource);
  }
  persist();
}

function refreshTempo() {
  const out = document.querySelector('output[data-tempo]');
  if (out) out.textContent = practiceSpeedPct + '% · ' + Math.round(practiceLick.tempo * practiceSpeedPct / 100) + ' bpm';
  const status = document.querySelector('[data-pass]');
  if (status) {
    const turn = activePracticeMix() === 'turns' ? (engine.isPlayerTurn() ? 'You · ' : 'Listen · ') : '';
    const rep = autoNext ? passNumber + ' / 3' : 'Pass ' + passNumber;
    status.textContent = turn + rep + (ramp && practiceSpeedPct >= 100 ? ' · At tempo' : '');
  }
}

function practiceOptions(initial: engine.PlayPlan): engine.PlaybackOptions {
  const catalog = reviewQueue ?? practiceList();
  const first = catalog.findIndex(l => l.id === practiceOriginId);
  const daily = !!reviewQueue && autoNext && !loopBars;
  const order = daily ? catalog.slice(first + 1)
    : autoNext && !loopBars ? [...catalog.slice(first + 1), ...catalog.slice(0, first)] : [];
  // Transpose on audio lookahead, so a large shelf doesn't delay the first note.
  const tonic = prefs.homeTonic;
  const pieces = [practiceLick];
  function pieceAt(index: number) {
    return pieces[index] ??= transposeLickToTonic(structuredClone(order[index - 1]), tonic);
  }
  const run: PracticeRun = { ramp, start: practiceSpeedPct, mode: initial.mode, pieces: order.length + 1, finite: daily };
  function passAt(turn: number) {
    const pass = practicePass(run, turn);
    if (daily && pass && pass.index > 0 && !run.ramp) {
      pass.speed = savedSpeed(order[pass.index - 1], tonic);
    }
    return pass;
  }
  return {
    planAt(turn) {
      const pass = passAt(turn);
      if (!pass) return null;
      const l = pieceAt(pass.index);
      return { ...initial, tempo: l.tempo * pass.speed / 100, notes: playingBars(l).flatMap(b => b.notes),
        spans: spansOf(l.chords, l.beats), beats: l.beats,
        loop: pass.index === 0 ? initial.loop : [0, l.bars.length * l.beats] };
    },
    onPass(turn) {
      const pass = passAt(turn)!;
      passNumber = pass.rep;
      practiceSpeedPct = pass.speed;
      const piece = pieceAt(pass.index);
      if (piece !== practiceLick) {
        practiceLick = piece;
        practiceMode = initial.mode;
        practiceSource = order[pass.index - 1];
        practiceOriginId = practiceLick.id;
        practiceBaseKey = order[pass.index - 1].key;
        selectedBar = selectedNote = loopBars = null;
        renderMain();
      }
      refreshTempo();
    },
    onEnd(error) {
      if (daily && !error && sessionMix) {
        autoNext=false;
        resetRun();
        renderMain();
        toast('Session complete.');
        return;
      }
      if (daily && !error) return finishReviews();
      autoNext = false;
      resetRun();
      renderMain();
      toast(error ?? 'Set complete.');
    },
  };
}

function startCard() {
  if (view !== 'discover' || !document.getElementById('swipe-card')) return;
  startWhenVisible = document.hidden;
  if (startWhenVisible) return;
  void startCurrent();
}

async function startCurrent() {
  const card = view === 'discover' ? getDiscoverCards()[0]?.lick : undefined;
  if (view === 'discover' && (!card || !document.getElementById('swipe-card'))) return;
  const request = ++audioRequest;
  clearTimeout(warmTimer);
  waitingForTap = false;
  recorder.stopTakePlayback();
  if (playingTake) showTakeStage(null);
  const plan = makePlan();
  const options = view === 'practice' ? practiceOptions(plan) : {
    onEnd(error?: string) { refreshPlayButtons(); if (error) toast(error); },
  };
  try {
    const started = engine.startPlayback(plan, options);
    refreshPlayButtons();
    await started;
    if (request !== audioRequest) return;
    if (engine.isPlaying()) {
      if (card) {
        if (!cardListenStart) cardListenStart = Date.now();
        // Give the current line priority. Warm the likely next notes for both
        // directions only after the first attack has reached the player.
        warmTimer = window.setTimeout(() => warmNextCards(card), 320);
      }
      startPlayheadLoop();
    }
  } catch (err) {
    if (request !== audioRequest) return;
    if (card && err instanceof engine.AudioLocked) {
      waitingForTap = true;
      void engine.warmGuitar(plan).catch(() => {});
    } else toast(err instanceof Error ? err.message : 'Audio failed to load.');
  }
  refreshPlayButtons();
}

function refreshAudio() {
  if (engine.isPlaying()) void startCurrent();
}

async function togglePlay(): Promise<void> {
  if (coach) { stopListening(); return; }
  if (engine.isPlaying() && !engine.awaitingGesture()) {
    stopAllAudio();
    refreshPlayButtons();
  } else {
    if (view === 'practice') resetRun();
    await startCurrent();
  }
}

function refreshPlayButtons(): void {
  const playing = engine.isPlaying() && !engine.awaitingGesture();
  const instruction = document.getElementById('listen-hint');
  if (instruction) instruction.textContent = waitingForTap ? 'Tap the card to start the sound' : instruction.dataset.hint!;
  document.querySelectorAll<HTMLButtonElement>('[data-role="play-btn"]').forEach((btn) => {
    btn.textContent = playing ? 'Stop' : btn.dataset.idleLabel || 'Play';
    btn.classList.toggle('primary', !playing);
  });
}

/* ---------- Persistent Global Key Roller ---------- */

function retunePractice(tonic: number) {
  closeListening();
  recorder.stopRecording();
  if (playingTake) stopAllAudio();
  selectedNote = null;
  practiceLick = transposeLickToTonic(structuredClone(practiceSource), tonic);
}

function retuneDraft(tonic: number) {
  draftLick = transposeLickToTonic(structuredClone(draftSource), tonic);
  writeChordText = writeChords(draftLick.chords, draftLick.key);
}

function practiceShift(): number {
  return shortestShift(practiceBaseKey.tonic, practiceLick.key.tonic);
}

function tryPracticeKey(tonic: number): void {
  retunePractice(mod12(tonic));
  const shift = practiceShift();
  const saved = prefs.progress[practiceOriginId]?.keys.find(k => k.shift === shift);
  if (saved && !ramp) practiceSpeedPct = saved.tempoPct;
  refreshAudio();
  renderMain();
}

function homeKeyButton(line: Lick): string {
  if (line.key.tonic === prefs.homeTonic) return '';
  const name = keyName({ tonic: line.key.tonic, minor: false });
  return `<button class="use-key" data-act="set-home-key">Set ${name} as home</button>`;
}

// Only the home roller, its shortcuts and the explicit "Set … as home" action
// change the saved key. Tapping the current home brings just this line back.
function setHomeTonic(newTonic: number): void {
  const t = mod12(newTonic);
  if (t !== prefs.homeTonic) {
    prefs.homeTonic = t;
    retunePractice(t);
    retuneDraft(t);
    persist();
  } else if (view === 'practice' && practiceLick.key.tonic !== t) {
    tryPracticeKey(t);
    return;
  } else if (view === 'write' && draftLick.key.tonic !== t) {
    retuneDraft(t);
  } else return;
  refreshAudio();
  renderMain();
  syncRollerVisual();
}

let rollerTimer = 0;
let rollerDragging = false;
let rollerAbort: AbortController | undefined;
// WebKit can run the module before the external stylesheet has sized the
// reel. Recenter on the saved key after layout, including device rotation.
const rollerLayout = new ResizeObserver(() => {
  clearTimeout(rollerTimer);
  syncRollerVisual();
});

function buildRoller(): string {
  const names = Array.from({ length: 12 }, (_, i) => keyName({ tonic: i, minor: false }));
  const cells = [0, 1, 2]
    .flatMap(() => names)
    .map((label, idx) => `<span data-tonic="${idx % 12}" class="${idx % 12 === prefs.homeTonic ? 'on' : ''}">${label}</span>`)
    .join('');
  return `<div class="roller-wrap"><span class="roller-label">Home</span><div class="roller"><div class="reel" id="key-reel" role="slider" tabindex="0" aria-label="Home key" aria-valuemin="0" aria-valuemax="11">${cells}</div></div></div>`;
}

function syncRollerVisual(): void {
  const reel = document.getElementById('key-reel');
  if (!reel) return;
  const FACE = 48;
  reel.setAttribute('aria-valuenow', String(prefs.homeTonic));
  reel.setAttribute('aria-valuetext', keyName({ tonic: prefs.homeTonic, minor: false }));
  reel.querySelectorAll('span').forEach((s, i) => s.classList.toggle('on', i % 12 === prefs.homeTonic));
  const targetLeft = (12 + prefs.homeTonic + 0.5) * FACE - reel.clientWidth / 2;
  if (Math.abs(reel.scrollLeft - targetLeft) > 3) reel.scrollLeft = targetLeft;
}

function wireRoller(): void {
  const reel = document.getElementById('key-reel');
  if (!reel) return;
  clearTimeout(rollerTimer);
  const FACE = 48;
  syncRollerVisual();
  rollerLayout.disconnect();
  rollerLayout.observe(reel);

  reel.addEventListener('scroll', () => {
    const mid = Math.round((reel.scrollLeft + reel.clientWidth / 2) / FACE - 0.5);
    reel.querySelectorAll('span').forEach((s, i) => s.classList.toggle('on', i === mid));
    clearTimeout(rollerTimer);
    rollerTimer = window.setTimeout(() => {
      if (rollerDragging || !reel.isConnected) return;
      const tonic = mod12(mid);
      if (tonic !== prefs.homeTonic) setHomeTonic(tonic);
      else syncRollerVisual();
    }, 130);
  });

  reel.addEventListener('click', (e) => {
    const span = (e.target as Element).closest<HTMLElement>('span[data-tonic]');
    if (span) setHomeTonic(Number(span.dataset.tonic));
  });

  let startX = 0;
  let startScroll = 0;
  let moved = false;
  rollerAbort?.abort();
  rollerAbort = new AbortController();
  rollerDragging = false;
  reel.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    rollerDragging = true;
    moved = false;
    startX = e.clientX;
    startScroll = reel.scrollLeft;
  });
  window.addEventListener('pointermove', (e) => {
    if (!rollerDragging) return;
    if (Math.abs(e.clientX - startX) > 4) moved = true;
    if (moved) reel.scrollLeft = startScroll - (e.clientX - startX);
  }, { signal: rollerAbort.signal });
  window.addEventListener('pointerup', () => {
    if (!rollerDragging) return;
    rollerDragging = false;
    if (moved) reel.dispatchEvent(new Event('scroll'));
  }, { signal: rollerAbort.signal });
}

/* ---------- Discover Logic ---------- */

function getDiscoverCards(forecast?: { skip: string; weights: Record<string, number> }): { lick: Lick; reason: string }[] {
  if (discoverFilter === 'repertoire') return [];
  // Previously reviewed cards can only reappear by explicit request. Personal
  // imports live on the shelf, separate from unsolicited recommendations.
  const catalog = discoverFilter === 'later'
    ? allCatalog().filter(l => prefs.progress[l.id]?.shelf === 'later')
    : [...STARTER_REPERTOIRE, ...moreLines];
  const candidates = catalog.filter(l => l.id !== forecast?.skip && !skipped.has(l.id) && (prefs.sound.voice !== 'violin' || fitsViolin(l)));
  return rankDiscoverFeed(candidates, forecast?.weights ?? prefs.tasteWeights,
    replayReviewed || discoverFilter === 'later' ? [] : prefs.swipes,
    discoverFilter === 'later' ? 'for-you' : discoverFilter, prefs.tasteCount + (forecast ? 1 : 0));
}

function warmNextCards(current: Lick) {
  if (view !== 'discover' || document.hidden || getDiscoverCards()[0]?.lick.id !== current.id) return;
  const connection = (navigator as Navigator & {connection?: {saveData?: boolean}}).connection;
  if (connection?.saveData) return;
  const seen = new Set<string>();
  for (const verdict of ['like', 'pass'] as const) {
    const weights = updateTasteWeights(prefs.tasteWeights, describeLick(current).features, verdict, 2);
    const next = getDiscoverCards({ skip: current.id, weights })[0]?.lick;
    if (!next || seen.has(next.id)) continue;
    seen.add(next.id);
    const line = transposeLickToTonic(next, prefs.homeTonic);
    void engine.warmGuitar({
      tempo: line.tempo * cardSpeedPct / 100, beats: line.beats, voice: selectedVoice(),
      notes: playingBars(line).flatMap(b => b.notes), spans: spansOf(line.chords, line.beats),
      mode: hasCardBacking(line) ? 'both' : 'lead', loop: [0, line.bars.length * line.beats],
    }).catch(() => {}); // A failed prediction never interrupts the current card.
  }
}

function resetDiscovery(filter: DiscoverFilter) {
  stopAllAudio();
  cardHeardSec = 0;
  discoverFilter = filter;
  skipped = new Set();
  replayReviewed = false;
  undoSwipe = undefined;
  renderMain();
  window.scrollTo(0, 0);
  startCard();
}

function writeMoreLines() {
  // Only after opting in. Leave two contrasting templates in each new set.
  const order = rankDiscoverFeed(STARTER_REPERTOIRE, prefs.tasteWeights, [], 'for-you');
  const alternatives = order.slice(4);
  const start = Math.floor(Math.random() * alternatives.length);
  const seeds = [...order.slice(0, 4), alternatives[start], alternatives[(start + 1) % alternatives.length]];
  const stamp = Date.now().toString(36);
  const next = seeds.map(({lick}, index) => {
    const l = structuredClone(lick);
    l.id = 'take-' + stamp + '-' + index;
    l.title = lick.title + ' · variation';
    l.touchstone = 'New variation';
    l.teaches = 'Listen for how the line arrives at the next chord. Save it to edit the phrasing.';
    l.subtitle = 'A different line over the same changes.';
    l.custom = true;
    const blanks = l.chords.map(() => ({seed: Math.floor(Math.random() * 1e9), notes: []}));
    l.bars = writeBars(l.chords, l.key, l.beats, l.wish, blanks);
    return l;
  });
  moreLines = next;
}


function handleSwipe(lick: Lick, verdict: SwipeVerdict): void {
  stopAllAudio();
  const listened = Math.round(cardHeardSec);
  cardHeardSec = 0;
  const previous = { weights: prefs.tasteWeights, swipes: prefs.swipes, progress: prefs.progress[lick.id],
    count: prefs.tasteCount, lines: moreLines, custom: prefs.customLicks, filter: discoverFilter, replay: replayReviewed, seen: new Set(skipped) };
  undoSwipe = () => {
    stopAllAudio();
    cardHeardSec = listened;
    moreLines = previous.lines;
    prefs.tasteCount = previous.count;
    prefs.tasteWeights = previous.weights;
    prefs.swipes = previous.swipes;
    prefs.customLicks = previous.custom;
    if (previous.progress) prefs.progress[lick.id] = previous.progress;
    else delete prefs.progress[lick.id];
    discoverFilter = previous.filter;
    replayReviewed = previous.replay;
    skipped = previous.seen;
    undoSwipe = undefined;
    persist();
    renderMain();
    toast('Swipe undone');
    startCard();
  };
  skipped.add(lick.id);

  const { features } = describeLick(lick);
  prefs.tasteWeights = updateTasteWeights(prefs.tasteWeights, features, verdict, listened);
  if (verdict !== 'later') prefs.tasteCount++;
  // Retain the latest starter ratings when old, one-off variations age out.
  const history = prefs.swipes.filter(s => s.id !== lick.id);
  const older = history.slice(0, -300).filter(s => STARTER_REPERTOIRE.some(l => l.id === s.id));
  prefs.swipes = [...older, ...history.slice(-300),
    { id: lick.id, verdict, at: Date.now(), listenedSec: listened, features }];

  if (verdict === 'like' || verdict === 'favourite' || verdict === 'later') {
    if (lick.custom && !prefs.customLicks.some(l => l.id === lick.id)) prefs.customLicks = [structuredClone(lick), ...prefs.customLicks];
    const shelf = verdict === 'favourite' ? 'favourite' : verdict === 'later' ? 'later' : 'repertoire';
    prefs.progress[lick.id] = prefs.progress[lick.id]
      ? { ...prefs.progress[lick.id], shelf, updatedAt: Date.now() }
      : createProgress(lick.id, shelf);
  } else if (prefs.progress[lick.id]?.shelf === 'later') {
    prefs.progress[lick.id] = {...prefs.progress[lick.id], shelf:'practice', updatedAt:Date.now()};
  }
  persist();

  const label =
    verdict === 'favourite'
      ? 'Loved · saved to Repertoire'
      : verdict === 'like'
        ? 'Added to Repertoire'
        : verdict === 'later'
          ? 'Saved for later'
          : 'Skipped';
  const player=playerFor(lick.id);
  toast(player && verdict!=='later' ? (verdict==='pass'?'Less':'More')+' like '+player.name+(verdict==='pass'?'':' · Saved') : label);
  renderMain();
  startCard();
}

function savedSpeed(lick: Lick, tonic: number): number {
  const shift = shortestShift(lick.key.tonic, tonic);
  return prefs.progress[lick.id]?.keys.find(k => k.shift === shift)?.tempoPct ?? 75;
}

let lastStandard = practiceSource;
let lastPattern = PATTERNS[0];
function openPattern(mode: number, pos: number, line: number, tonic = prefs.homeTonic) {
  const lick = PATTERNS.find(l=>l.id===patternId(mode,pos,line));
  if (lick) openInPractice(lick,{tonic});
}

function openInPractice(lick: Lick, opts: { ear?: boolean; tonic?: number; reviews?: Lick[] } = {}): void {
  stopAllAudio();
  if (reviewQueue && !opts.reviews) leaveSet();
  reviewQueue = opts.reviews;
  undoSwipe = undefined;
  if (patternInfo(lick.id)) {
    lastPattern = lick;
    if (practiceMode === 'chords') practiceMode = 'both';
  }
  else lastStandard = lick;
  practiceOriginId = lick.id;
  practiceBaseKey = lick.key;
  practiceSource = structuredClone(lick);
  // A draft or import can request its own opening key for this piece only.
  retunePractice(opts.tonic ?? prefs.homeTonic);
  practiceVoice = selectedVoice();
  if (sessionMix && practiceVoice==='violin' && reviewQueue?.some(l=>!fitsViolin(l))) {
    practiceVoice='connected';
    toast('Using nylon for notes below violin range.');
  }
  if (lick.custom && !prefs.customLicks.some(l => l.id === lick.id)) {
    prefs.customLicks.unshift(structuredClone(lick));
    persist();
  }
  if (!prefs.progress[lick.id]) {
    prefs.progress[lick.id] = createProgress(lick.id, lick.custom && !moreLines.some(l => l.id === lick.id) ? 'repertoire' : 'practice');
    persist();
  }
  practiceSpeedPct = ramp ? prefs.rampStart : savedSpeed(lick, practiceLick.key.tonic);
  earFirst = opts.ear ?? false;
  loopBars = null;
  selectedBar = null;
  selectedNote = null;
  view = 'practice';
  renderShell();
  window.scrollTo(0, 0);
}

/* ---------- Views ---------- */

function renderShell(): void {
  if (view !== 'practice') recorder.stopRecording();
  activeSheet?.destroy();
  activeSheet = null;
  const app = $('#app');
  const message = $('#toast');
  app.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <span class="wordmark">Stringwork</span>
        <nav class="nav-pills" aria-label="Primary">
          <button data-nav="discover" ${view === 'discover' ? 'aria-current="page"' : ''}>Discover</button>
          <button data-nav="practice" ${view === 'practice' ? 'aria-current="page"' : ''}>Practice</button>
          <button data-act="patterns">Patterns</button>
          <button data-nav="write" ${view === 'write' ? 'aria-current="page"' : ''}>Write</button>
        </nav>
      </div>
      <div class="top-right">
        ${buildRoller()}
        <button class="sound-btn" data-act="open-sound" title="Sound engine & footswitch">
          <span class="sound-dot"></span>${esc(voiceLabel(prefs.sound.voice))}
        </button>
      </div>
    </header>
    <main class="stage" id="stage"></main>
    <dialog class="sheet" id="modal"></dialog>
  `;
  $('.topbar').after(message);
  wireRoller();
  renderMain();
  startCard();
}

function renderMain(): void {
  clearTimeout(dayTimer);
  activeSheet?.destroy();
  activeSheet = null;
  refreshSoundLabel();
  const stage = $('#stage');
  $('#app').classList.toggle('discovering', view === 'discover' && discoverFilter !== 'repertoire');
  const onPattern = view==='practice' && !!patternInfo(practiceOriginId);
  for (const [selector,active] of [['[data-act="patterns"]',onPattern],['[data-nav="practice"]',view==='practice' && !onPattern]] as const) {
    if (active) $(selector).setAttribute('aria-current','page');
    else $(selector).removeAttribute('aria-current');
  }
  stage.classList.toggle('score', view === 'practice');
  if (view === 'discover') renderDiscover(stage);
  else if (view === 'practice') renderPractice(stage);
  else renderWrite(stage);
}

function renderDiscover(stage: HTMLElement): void {
  const shelf = reviews();
  shelfDay = midnight(shelf.now);
  dayTimer = window.setTimeout(renderMain, midnight(afterDays(shelf.now, 1)) - shelf.now + 100);
  const repCount = shelf.saved.length;
  const laterCount = Object.values(prefs.progress).filter((p) => p.shelf === 'later').length;

  const tabs: [DiscoverFilter, string][] = [
    ['for-you', 'For You'],
    ['repertoire', shelf.due.length ? `Repertoire · ${shelf.due.length} due` : `Repertoire${repCount ? ` · ${repCount}` : ''}`],
    ['later', `Later${laterCount ? ` · ${laterCount}` : ''}`],
    ['runs', 'Runs'],
    ['fiddle', 'Fiddle'],
    ['solos', 'Solos'],
    ['speed', 'Speed'],
  ];

  const filters = `<div class="filter-tabs">
    ${tabs.map(([id,label],i)=>`<button data-filter="${id}" aria-pressed="${discoverFilter===id}">
      <span class="full-label">${label}</span>${i<2?`<span class="short-label">${i?'Saved':'For You'}</span>`:''}</button>`).join('')}
    <button data-act="players" class="feed-link">Players</button>
    <select id="more-filters" aria-label="More Discover filters">
      <option disabled ${tabs.slice(0,2).some(([id])=>id===discoverFilter)?'selected':''}>More</option>
      ${tabs.slice(2).map(([id,label])=>`<option value="${id}" ${id===discoverFilter?'selected':''}>${id==='later'?'Later':label}</option>`).join('')}
    </select></div>`;
  if (discoverFilter === 'repertoire') {
    stage.innerHTML = `<div class="filter-strip">${filters}<div id="all-takes">${takeButton()}</div></div>` + shelfView(shelf,likedLines(prefs,allCatalog()));
    return;
  }

  let feed = getDiscoverCards();
  if (!feed.length && prefs.freshVariations && discoverFilter === 'for-you' && !replayReviewed) {
    writeMoreLines();
    feed = getDiscoverCards();
  }

  const top = feed[0];
  const strip = `<div class="filter-strip">
    ${filters}
    <button class="ghost taste-toggle" data-act="open-taste">My style</button>
    </div>`;
  if (!top) {
    const later = discoverFilter === 'later';
    stage.innerHTML = strip + `<div class="discover-card done-card">
      <h2 class="card-title">${later ? 'Nothing waiting for another listen' : 'You’ve reached the end of this set'}</h2>
      <p class="card-sub">${prefs.sound.voice === 'violin' ? 'Only lines within violin range appear here. Switch to guitar for lower notes.' : later ? 'Tap Later on a line to come back to it here.' : repCount ? 'Your saved lines are ready in Repertoire.' : 'Try another set or write a line over your own chords.'}</p>
      <div class="deck-group">
        ${undoSwipe ? '<button data-act="undo-swipe">↶ Undo</button>' : ''}
        ${later || discoverFilter !== 'for-you' ? '<button data-filter="for-you">For You</button>' : ''}
        ${discoverFilter === 'for-you' ? '<button class="primary" data-act="more-lines">Keep going with fresh variations</button>' : ''}
        ${!later ? '<button data-act="review-again">Listen again</button>' : ''}
        ${repCount ? '<button data-filter="repertoire">Open Repertoire</button>' : ''}
      </div>
    </div>`;
    return;
  }

  const cardLick = transposeLickToTonic(top.lick, prefs.homeTonic);
  const effectiveBpm = Math.round((cardLick.tempo * cardSpeedPct) / 100);

  const influence=playerFor(top.lick.id);
  const details = describeLick(top.lick);
  const subtitle = [traitName(details.level), ...details.techniques.slice(0, 2)].join(' · ');
  const hint = top.reason || (prefs.tasteCount < 3 ? '← Skip     ↑ Love     Like →' : subtitle);
  stage.innerHTML = `
    ${strip}
    <div class="card-stack">
      <article id="swipe-card" data-id="${esc(top.lick.id)}" aria-labelledby="line-name">
        <div class="swipe-badge" aria-hidden="true"></div>
        ${influence?`<button class="influence" data-act="players" data-player="${influence.name}">
          <span>Inspired by <b>${influence.name}</b></span><span>${influence.instrument} ↗</span></button>`:''}
        <header class="line-meta">
          <div>
            <div class="line-kicker">${esc(traitName(details.style))} <span>·</span> ${effectiveBpm} bpm <span>·</span> ${cardLick.beats}/4</div>
            <h1 class="card-title" id="line-name" aria-live="polite">${esc(cardLick.title)}</h1>
          </div>
          <button data-act="open-card-practice">Practice ↗</button>
        </header>
        <p class="card-description">${esc(cardLick.teaches)}</p>
        <div class="tab-scroll" id="discover-tab"></div>
        <div class="card-caption">
          <div id="listen-hint" data-hint="${esc(hint)}">${esc(waitingForTap ? 'Tap the card to start the sound' : hint)}</div>
          <div class="score-pages" hidden>
            <button data-act="score-prev" aria-label="Previous tab page">${icon('prev')}</button>
            <span></span>
            <button data-act="score-next" aria-label="Next tab page">${icon('next')}</button>
          </div>
        </div>
        <div class="card-play-group">
          <button class="primary play-big" data-role="play-btn" data-idle-label="Play" data-act="play">${engine.isPlaying() ? 'Stop' : 'Play'}</button>
          <button data-act="card-speed" aria-pressed="${cardSpeedPct < 100}">${cardSpeedPct}%</button>
          ${melodyButton(cardLick)}
          <button data-act="card-backing" aria-pressed="${hasCardBacking(cardLick)}">Chords</button>
        </div>
      </article>
      ${swipeControls(!!undoSwipe)}
    </div>
  `;

  const pager = $('.score-pages', stage);
  activeSheet = new TabSheet($('#discover-tab', stage), {
    onPage(index, count) {
      pager.hidden = count < 2;
      $('span', pager).textContent = (index + 1) + ' / ' + count;
      $<HTMLButtonElement>('[data-act="score-prev"]', pager).disabled = index === 0;
      $<HTMLButtonElement>('[data-act="score-next"]', pager).disabled = index === count - 1;
    },
  });
  activeSheet.update({
    bars: playingBars(cardLick), layoutBars: cardLick.bars,
    spans: spansOf(cardLick.chords, cardLick.beats),
    key: cardLick.key,
    beats: cardLick.beats,
    selectedBar: null,
    selectedNote: null,
    loop: null,
    interactive: false,
    compact: true,
  });

  wireCardSwipe($('#swipe-card', stage), verdict => handleSwipe(top.lick, verdict), () => {
    if (!engine.isPlaying() || engine.awaitingGesture() || waitingForTap) startCard();
  }, () => {
    if (waitingForTap || engine.awaitingGesture()) void engine.getAudioContext().resume().catch(() => {});
  }, dir=>{
    const weights=updateTasteWeights(prefs.tasteWeights,details.features,dir,Math.round(cardHeardSec));
    const next=getDiscoverCards({skip:top.lick.id,weights})[0]?.lick;
    return next?'Next · '+(playerFor(next.id)?.name ?? traitName(describeLick(next).style)):'';
  });
}

let feedScroll=0;
function openPlayers(name='') {
  const modal=$<HTMLDialogElement>('#modal');
  const back=!!modal.querySelector('.player-entry') && !name;
  if (modal.querySelector('.player-list')) feedScroll=modal.scrollTop;
  else if (!back) feedScroll=0;
  if (!modal.open && engine.isPlaying()) modal.addEventListener('close',()=>startCard(),{once:true});
  stopAllAudio();
  refreshPlayButtons();
  modal.innerHTML=playerDirectory(name,STARTER_REPERTOIRE);
  if (!modal.open) modal.showModal();
  modal.scrollTop=back?feedScroll:0;
}

function openTaste(confirmReset = false): void {
  const modal = $<HTMLDialogElement>('#modal');
  if (!modal.open) {
    const resume = engine.isPlaying();
    stopAllAudio();
    refreshPlayButtons();
    modal.addEventListener('close', () => { if (resume && view==='discover') startCard(); }, { once: true });
  }
  const count = prefs.tasteCount;
  const rows = tasteSummary(prefs.tasteWeights);
  modal.innerHTML = `
    <div class="sheet-head">
      <h2>My style</h2>
      <button data-act="close-modal">Done</button>
    </div>
    <button class="ghost" data-act="sync-choices">Sync picks between devices →</button>
    ${listenStory(prefs)}
    ${styleStory(prefs,[...prefs.customLicks,...STARTER_REPERTOIRE,...PATTERNS])}
    <p class="taste-note">${count ? count + (count === 1 ? ' rating' : ' ratings') + ' on this device' : 'No ratings yet'} · Love counts twice. Quick skips count less. Later keeps a line unrated.</p>
    ${count ? `<table class="taste-table">
      <thead><tr><th></th><th>More of</th><th>Less of</th></tr></thead>
      <tbody>${rows.map(r => `<tr><th scope="row">${r.label}</th><td>${esc(r.more.join(', ') || '—')}</td><td>${esc(r.less.join(', ') || '—')}</td></tr>`).join('')}</tbody>
    </table>` : '<p>Swipe right to like a line, left to skip it, or up to love it. Your preferences for style, feel, tempo, difficulty and technique will appear here.</p>'}
    <p class="taste-note">For You looks for a change of feel every fifth pick. Difficulty reflects note speed, double stops and fret jumps at the original tempo.</p>
    <button class="voice-option" data-act="toggle-variations" aria-pressed="${prefs.freshVariations}">
      <span><strong>Fresh variations</strong><small>Keep For You going with new lines after the original set.</small></span>
      <span>${prefs.freshVariations ? 'On' : 'Off'}</span>
    </button>
    <div class="sheet-section">
      ${confirmReset ? `<p>Clear your taste profile? Your Repertoire, Later, skipped lines and practice progress will stay as they are.</p>
        <div class="deck-group"><button data-act="cancel-reset">Cancel</button><button class="clay" data-act="confirm-reset">Clear preferences</button></div>`
        : `<button class="ghost" data-act="reset-taste" ${count ? '' : 'disabled'}>Reset taste</button>`}
    </div>`;
  if (!modal.open) modal.showModal();
}

function updateTakeControls() {
  const all = document.getElementById('all-takes');
  if (all) all.innerHTML = takeButton();
  const panel = document.getElementById('take-panel');
  if (!panel) return;
  const state = recorder.recordingState();
  const label = { idle: 'Record Me', requesting: 'Cancel', recording: 'Stop Rec', saving: 'Saving…' }[state];
  $('#record-controls').innerHTML = `<button data-act="record" aria-pressed="${state === 'recording'}"
    ${state === 'saving' ? 'disabled' : ''}>${label}</button>${takeButton(practiceOriginId)}`;
  panel.innerHTML = recordPanel(latestTake(practiceOriginId, practiceLick.key), playingTake);
  panel.hidden = !panel.innerHTML;
}

function showTakeStage(id: string | null) {
  playingTake = id;
  updateTakeControls();
  refreshPlayButtons();
}

async function toggleRecording() {
  if (recorder.recordingState() !== 'idle') {
    recorder.stopRecording();
    updateTakeControls();
    return;
  }
  stopAllAudio();
  if (autoNext) { autoNext = false; renderMain(); }
  refreshPlayButtons();
  try {
    const take = await recorder.record({
      lickId: practiceOriginId, title: practiceLick.title, key: { ...practiceLick.key },
      tempo: practiceLick.tempo * practiceSpeedPct / 100,
    }, updateTakeControls);
    if (!take) return;
    await refreshTakeIndex();
    updateTakeControls();
    toast(take.temporary ? 'Storage full or unavailable. Save the file from Takes before closing.' :
      `Take saved · ${take.title} · ${keyName(take.key)}`);
  } catch (error) {
    toast(error instanceof DOMException && error.name === 'NotAllowedError'
      ? 'Allow microphone access for Stringwork, then tap Record Me.'
      : error instanceof Error ? error.message : 'Could not record. Check microphone access.');
  }
}

let toolsOpen = false;
let locked = false;
type Attempt = {
  before: ReturnType<typeof createProgress>;
  speed: number;
  streak: number;
  at: number;
  locked: boolean;
  verdict: Verdict;
  grade: Verdict['grade'];
};
let coach: { checking?:boolean; completed?:number; mic?: Listener; streak: number; last?: Attempt; message?: string } | undefined;

function closeListening() {
  coach?.mic?.stop();
  coach = undefined;
}

function stopListening() {
  if (!coach?.mic) return;
  coach.mic.stop();
  coach.mic = undefined;
  if (!coach.last) coach = undefined;
  renderMain();
}

function applyResult(rep: Attempt, clean: boolean) {
  if (!coach) return;
  const streak = clean ? rep.streak + 1 : 0;
  const step = rep.locked ? 0 : !clean ? -5 : streak === 3 ? 4 : 0;
  const nextPct = Math.max(25, Math.min(130, rep.speed + step));
  const result = recordPracticeRep(rep.before, practiceShift(), clean, rep.speed, { at: rep.at, nextPct });
  if (!melodyActive(practiceLick)) {
    prefs.progress[practiceOriginId] = result.next;
    logListen(prefs,practiceLick,rep.at,clean);
    persist();
  }
  practiceSpeedPct = nextPct;
  coach.streak = streak % 3;
  rep.grade = clean ? 'clean' : 'miss';
}

function overrideGrade(clean: boolean) {
  const rep = coach?.last;
  if (!coach || !rep || rep.grade === (clean ? 'clean' : 'miss')) return;
  // Stop the count-in at the superseded speed. Replay the original
  // transaction, including its timestamp, rather than adding another rep.
  coach.mic?.stop();
  coach.mic = undefined;
  applyResult(rep, clean);
  renderMain();
}

function beginListening(checking=false) {
  if (recorder.recordingState() !== 'idle') return toast('Finish recording before listening.');
  if (!targets(makePlan()).length) return toast('Select a bar with notes first.');
  const previous = coach;
  ramp = autoNext = earFirst = false;
  stopAllAudio();
  selectedBar = selectedNote = null;
  coach = checking ? {checking,streak:0} : previous ?? { streak: 0 };
  coach.message = '';
  const session = coach;
  const mic = new Listener({
    check: checking ? message=>{
      if(coach!==session) return;
      session.mic=undefined;
      session.checking=false;
      session.message=message;
      renderMain();
    } : undefined,
    pause:()=>sessionMix && session.completed===3 ? 3200 : 850,
    phrase: ()=>{
      if(sessionMix && reviewQueue && session.completed===3){
        const next=reviewQueue[reviewQueue.findIndex(l=>l.id===practiceOriginId)+1];
        if(next){
          practiceSource=structuredClone(next);
          practiceBaseKey=next.key;
          practiceOriginId=next.id;
          practiceLick=transposeLickToTonic(structuredClone(next),prefs.homeTonic);
          practiceSpeedPct=savedSpeed(next,prefs.homeTonic);
          session.completed=session.streak=0;
          session.last=undefined;
          renderMain();
        }
      }
      return makePlan();
    },
    tick(beat, count, bar) {
      activeSheet?.movePlayhead(beat);
      const status = document.getElementById('mic-beat');
      if (!status) return;
      const text = checking ? (bar?'Play G · B · high E':'Quiet · listen for four clicks') : count ? (bar ? 'Play · Bar ' + bar : 'Count in') + ' · ' + count : 'Listen';
      if (status.textContent !== text) status.textContent = text;
    },
    result(verdict) {
      if (coach !== session) return;
      const rep: Attempt = {
        before: prefs.progress[practiceOriginId] ?? createProgress(practiceOriginId, 'practice'),
        speed: practiceSpeedPct, streak: session.streak, at: Date.now(), locked, verdict, grade: verdict.grade,
      };
      session.last = rep;
      if (verdict.grade === 'unclear') session.mic = undefined;
      else {
        applyResult(rep, verdict.grade === 'clean');
        if(sessionMix && !loopBars && !melodyActive(practiceLick)){
          session.completed=(session.completed??0)+1;
          if(session.completed===3 && practiceOriginId===reviewQueue?.at(-1)?.id){
            session.mic?.stop();
            session.mic=undefined;
            session.completed=0;
            session.message='Session complete.';
          }
        }
      }
      renderMain();
      $('.coach').scrollIntoView({ block: 'nearest' });
    },
    problem(message) {
      if (coach !== session) return;
      session.mic = undefined;
      session.checking=false;
      session.message = message;
      renderMain();
    },
  });
  session.mic = mic;
  renderMain();
  void mic.start();
  $('.coach').scrollIntoView({block: 'nearest'});
}

function listeningPanel() {
  const { mic, last, message, streak } = coach!;
  const bpm = (pct: number) => Math.round(practiceLick.tempo * pct / 100);
  const tempo = (last && last.speed !== practiceSpeedPct ? bpm(last.speed) + ' → ' : '') + bpm(practiceSpeedPct) + ' bpm';
  const corrected = last && last.grade !== last.verdict.grade;
  const label = last?.grade === 'clean' ? 'Clean' : last?.grade === 'miss' ? 'Miss' : 'No grade';
  const detail = last?.verdict.grade === 'unclear' && !corrected ? last.verdict.message :
    last?.verdict.grade === 'miss' && !corrected ? [...new Set(last.verdict.marks.map(m =>
      ({ early: '‹ Rushed', late: '› Late', missed: '× Missed', extra: '+ Extra' })[m.kind]))].join('   ') :
    corrected ? 'Corrected' : !locked && streak ? streak + '/3 toward faster' : '';
  return `<section class="coach">
    <div class="listen-line">
      <button data-act="${mic ? 'listen-stop' : 'listen-again'}" class="primary">${mic ? 'Stop' : 'Listen again'}</button>
      <strong id="mic-beat">${mic ? last ? 'Next rep' : 'Starting…' : 'Mic off'}</strong>
      <span>${tempo}</span>
      <button data-act="listen-lock" aria-pressed="${locked}">${locked ? 'Locked' : 'Lock tempo'}</button>
    </div>
    ${coach!.checking ? '<p>Stay quiet for four clicks. Then pick the open G, B and high E strings about a second apart.</p>' : ''}
    ${message ? `<p role="alert">${esc(message)}</p>` : ''}
    ${last ? `<div class="listen-line" role="status" data-grade="${last.grade}">
      <div><b>${label}</b> ${detail}</div>
      ${last.grade !== 'miss' ? '<button data-act="listen-miss">Mark Miss</button>' : ''}
      ${last.grade !== 'clean' ? '<button data-act="listen-clean">Mark Clean</button>' : ''}
    </div>` : mic && !coach!.checking ? '<p>Play after one bar of clicks. Audio stays here and isn’t saved.</p>' : ''}
    ${melodyActive(practiceLick) ? '<p>Melody only · Add harmony to count toward mastery.</p>' : ''}
    ${!coach!.checking ? `<div class="listen-line">
      ${sessionMix?'<button data-act="next-piece">'+(reviewQueue?.at(-1)?.id===practiceOriginId?'Finish':'Next →')+'</button>':''}
      <button class="calibrate" data-act="listen-calibrate">${profile()?'Recalibrate':'Calibrate mic'}</button>
      ${sessionMix && coach!.completed ? '<span>'+(coach!.completed===3?'Next line shortly':coach!.completed+' / 3 reps')+'</span>':''}
    </div>`:''}
    ${!mic ? '<button data-act="listen-done">Done</button>' : ''}
  </section>`;
}

function renderPractice(stage: HTMLElement): void {
  const solo = melodyActive(practiceLick);
  const mix = activePracticeMix();
  const prog = prefs.progress[practiceOriginId] ?? createProgress(practiceOriginId, 'practice');
  const currentShift = practiceShift();
  const mastered = isFullyMastered(prog);
  const list = reviewQueue ?? practiceList();
  const position = list.findIndex(l => l.id === practiceOriginId) + 1;
  const lastReview = reviewQueue && position === list.length;
  const saved = prog.shelf === 'favourite' || prog.shelf === 'repertoire';

  const nextButton = `<button class="next-piece" aria-label="${lastReview ? 'Finish reviews' : 'Next lick'}" data-act="next-piece"
    ${!reviewQueue && list.length < 2 ? 'disabled' : ''}>${lastReview ? 'Finish' : 'Next →'}</button>`;
  const playButton = `<button class="primary play-big" data-role="play-btn" data-idle-label="Play" data-act="play">${engine.isPlaying() ? 'Stop' : 'Play'}</button>`;
  const grades = `<button class="clay" data-act="rep-miss" title="Drop tempo 6% (Shortcut: X)">Miss</button>
    <button class="sage" data-act="rep-clean" title="Raise tempo & build 3-key mastery (Shortcut: C)">Clean</button>`;

  const masteryChips = MASTERY_SHIFTS.map((shift) => {
    const km = prog.keys.find((k) => k.shift === shift);
    const label = keyName(transposeKey(practiceBaseKey, shift));
    const isNow = shift === currentShift;
    const isCert = !!km?.cleanAtTarget;
    return `<button class="key-chip${isNow ? ' active' : ''}${isCert ? ' certified' : ''}" data-practice-shift="${shift}" aria-pressed="${isNow}" title="Practice this line in ${label}">${label}${isCert ? ' ✓' : km && km.streak > 0 ? ` · ${km.streak}/3` : ''}</button>`;
  }).join('');

  let contextHtml = '';
  if (selectedNote && selectedBar !== null) {
    const chord = spanAt(spansOf(practiceLick.chords, practiceLick.beats), selectedNote.at).chord;
    const desc = selectedNote.spots
      .map((sp) => `<strong>${noteName(pitch(sp), practiceLick.key)}</strong> ${noteRole(pitch(sp), chord)}`)
      .join(' + ');
    contextHtml = `
      <div class="context-bar">
        <span>${desc}</span>
        <div class="context-actions">
          <button data-note-edit="down">Lower</button>
          <button data-note-edit="up">Higher</button>
          <button data-note-edit="str-down">Lower string</button>
          <button data-note-edit="str-up">Higher string</button>
          <button data-note-edit="art">${selectedNote.how ? `Artic: ${selectedNote.how}` : 'Hammer / Slide'}</button>
          <button data-note-edit="longer">Longer</button>
          <button data-note-edit="shorter">Shorter</button>
          <button class="clay" data-note-edit="remove">Remove</button>
        </div>
      </div>`;
  } else if (selectedBar !== null) {
    const b = practiceLick.bars[selectedBar];
    const inLoop = loopBars && loopBars[0] <= selectedBar && loopBars[1] > selectedBar;
    contextHtml = `
      <div class="context-bar">
        <span><strong>Bar ${selectedBar + 1}</strong> · tap another bar to extend the loop.</span>
        <div class="context-actions">
          <button data-bar-edit="loop">${inLoop ? 'Clear loop' : loopBars ? 'Loop to here' : 'Loop bar'}</button>
          ${solo ? '' : `<button data-bar-edit="rewrite">New variation</button>
          <button data-bar-edit="hold">${b.kept ? 'Unlock bar' : 'Hold bar'}</button>`}
          <button class="ghost" data-bar-edit="clear-sel">Done</button>
        </div>
      </div>`;
  }

  const routineHtml = activeRoutine
    ? (() => {
        const st = activeRoutine.routine.steps[activeRoutine.stepIndex];
        return `<div class="routine-banner">
          <div><strong>Step ${activeRoutine.stepIndex + 1}/${activeRoutine.routine.steps.length}: ${esc(st.label)}</strong> · ${st.minutes} min — <span style="color:var(--ink-soft)">${esc(st.note)}</span></div>
          <div class="deck-group">
            <button data-act="routine-next">${activeRoutine.stepIndex + 1 < activeRoutine.routine.steps.length ? 'Next step →' : 'Finish session'}</button>
            <button class="ghost" data-act="routine-stop">End</button>
          </div>
        </div>`;
      })()
    : '';

  stage.innerHTML = `
    ${routineHtml}
    ${saved || sessionMix ? `<div class="review-nav">
      <button class="ghost" data-act="repertoire">${icon('prev')} Repertoire</button>
      ${reviewQueue ? `<span aria-live="polite">${sessionMix?'Daily session':'Due today'} · ${position} of ${list.length}</span>` : ''}
      ${sessionMix && lastReview && !saved?'<button data-act="save-blend">+ Save</button>':''}
    </div>` : ''}
    ${patternInfo(practiceOriginId) && !coach ? patternPanel(practiceLick,saved,earFirst) : ''}
    <div class="practice-header">
      <div class="practice-title-wrap">
        <h1 class="practice-title">${esc(practiceLick.title)}</h1>
        <span class="practice-sub">${solo ? 'Play the top notes first. Keep those fingerings when you add the harmony.' : esc(practiceLick.teaches)}</span>
      </div>
      ${homeKeyButton(practiceLick)}
      <div class="mastery-strip">
        <span class="roller-label">${mastered ? 'Learned' : '3-Key Goal'}</span>
        ${masteryChips}
        <button class="ghost" data-act="open-repertoire">Switch</button>
      </div>
    </div>

    <div class="tab-box">
      <div class="tab-scroll" id="practice-tab"></div>
      ${
        earFirst
          ? `<div class="ear-veil" data-act="reveal-ear">
              <h3>Listen first</h3>
              <p>Hear the line over ${esc(writeChords(practiceLick.chords.slice(0, 4), practiceLick.key))} and find the shape by ear on your neck. Tap anywhere to reveal the tab.</p>
              <button class="primary" data-act="reveal-ear">Reveal Guitar Tab</button>
            </div>`
          : ''
      }
    </div>

    ${coach ? listeningPanel() : `
    <div class="transport ${saved ? 'review-controls' : ''}">
      ${playButton}
      <button data-act="listen" aria-pressed="false" aria-label="Listen" title="Grade my playing with the microphone">
        <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 10v4m4-9v14m5-17v20m5-15v10m4-7v4"/></svg>Listen</button>
      ${grades}${nextButton}
    </div>
    ${!profile() ? '<div class="mic-check"><button data-act="listen-calibrate">Calibrate mic</button> · Three open strings, once per device</div>' : ''}
    ${contextHtml}
    <div id="take-panel" hidden></div>
    <section class="practice-deck">
      ${ramp || autoNext || mix === 'turns' ? `<div class="pass-status">
        <span>${ramp ? 'Ramp +5%' : autoNext ? 'Three plays per piece' : 'Take turns'}</span>
        <strong data-pass aria-live="polite"></strong></div>` : ''}
      <div class="deck-row">
        <div class="stepper" role="group" aria-label="Tempo">
          <button data-speed="-5" aria-label="Slower">−</button>
          <output data-tempo></output>
          <button data-speed="5" aria-label="Faster">+</button>
        </div>
        <div id="record-controls"></div>
      </div>
      <div class="deck-row">
        ${melodyButton(practiceLick)}
        ${loopBars ? `<button data-act="clear-loop" aria-pressed="true">Loop ${loopBars[0] + 1}–${loopBars[1]} ×</button>` : ''}
        <button class="tools-toggle" data-act="tools" aria-expanded="${toolsOpen}">${icon('taste')} Options</button>
      </div>
      <div class="tools" ${toolsOpen ? '' : 'hidden'}>
        ${profile()?`<div class="mic-check"><button data-act="listen-calibrate">Recalibrate</button> · ${summary(profile()!)}</div>`:''}
        <div class="seg" role="group" aria-label="Playback mix">
          <button data-mode="both" aria-pressed="${mix === 'both'}">Line + Chords</button>
          <button data-mode="turns" aria-pressed="${mix === 'turns'}">Take Turns</button>
          <button data-mode="lead" aria-pressed="${mix === 'lead'}">Line Only</button>
          <button data-mode="chords" aria-pressed="${mix === 'chords'}">Chords Only</button>
        </div>
        <div class="deck-group">
          <button data-act="ramp" aria-pressed="${ramp}">${ramp ? 'Ramp +5%' : 'Start slow'}</button>
          <button data-act="toggle-ear" aria-pressed="${earFirst}">Ear-first</button>
          <button data-act="start-smart-session">Finger Session</button>
        </div>
      </div>
    </section>`}
  `;

  updateTakeControls();
  refreshTempo();
  activeSheet = new TabSheet($('#practice-tab', stage), {
    onBar: (barIdx) => {
      selectedNote = null;
      selectedBar = selectedBar === barIdx ? null : barIdx;
      renderMain();
    },
    onNote: (note, barIdx) => {
      if (solo) {
        // Only the full score is editable. Never write a reduced shape back.
        if (!engine.isPlaying()) void engine.previewNote(note, practiceVoice).catch(e => toast(e.message));
        return;
      }
      selectedBar = barIdx;
      selectedNote = selectedNote === note ? null : note;
      if (selectedNote && !engine.isPlaying()) {
        void engine.previewNote(selectedNote, practiceVoice).catch(e => toast(e.message));
      }
      renderMain();
    },
  });

  activeSheet.update({
    bars: playingBars(practiceLick), layoutBars: practiceLick.bars,
    spans: spansOf(practiceLick.chords, practiceLick.beats),
    key: practiceLick.key,
    beats: practiceLick.beats,
    selectedBar,
    selectedNote,
    loop: loopBars,
    interactive: !coach,
    heard: coach?.last && coach.last.grade===coach.last.verdict.grade && coach.last.grade!=='unclear' ? makePlan().loop as [number,number] : undefined,
    marks: coach?.last?.grade === 'miss' && coach.last.verdict.grade === 'miss' ? coach.last.verdict.marks : [],
  });
}

function renderWrite(stage: HTMLElement): void {
  const styles: [LineStyle, string][] = [
    ['mix', 'Mix'],
    ['sixths', 'Sixths'],
    ['thirds', 'Thirds'],
    ['steel', 'Steel moves'],
    ['open', 'Open strings'],
    ['fiddle', 'Fiddle on guitar'],
    ['melody', 'Melody'],
    ['arpeggio', 'Arpeggios'],
    ['scale', 'Scales'],
    ['skip', 'String skips'],
    ['chromatic', 'Chromatic speed'],
  ];

  const examples = [
    'something sparse in thirds over G D Em C',
    'Bryan Sutton fiddle line over A D E A',
    'Blake Mills open strings over A E/G# F#m7 D',
    '20 minute routine: ear first then sixths in three keys',
  ];

  stage.innerHTML = `
    <section class="write-panel">
      <div>
        <div class="deck-row">
          <label class="field-label" for="plain-prompt">Describe a line or a routine</label>
          <button data-act="bring-line">Bring a line · Tab, MIDI or audio</button>
        </div>
        <div class="prompt-row">
          <input id="plain-prompt" class="text-input" value="${esc(writePromptText)}" placeholder="e.g. something sparse in thirds over G D Em C" />
          <button class="primary" data-act="run-prompt">Write it</button>
        </div>
        <div class="chip-row" style="margin-top:8px">
          ${examples.map((ex) => `<button class="ghost" data-example="${esc(ex)}">${esc(ex)}</button>`).join('')}
        </div>
      </div>

      <div>
        <label class="field-label" for="chord-box">Or type a song’s chords (letters or Nashville numbers: 1 5 6m 4)</label>
        <div class="prompt-row">
          <input id="chord-box" class="text-input chord-input" value="${esc(writeChordText)}" autocomplete="off" spellcheck="false" />
          <button data-act="apply-chords">Generate</button>
        </div>
      </div>

      <div class="chip-row">
        ${styles.map(([id, label]) => `<button data-wstyle="${id}" aria-pressed="${writeStyle === id}">${label}</button>`).join('')}
      </div>

      <div class="deck-row">
        <div class="deck-group">
          <div class="seg">
            <button data-wbusy="1" aria-pressed="${writeBusy === 1}">Sparse</button>
            <button data-wbusy="2" aria-pressed="${writeBusy === 2}">Medium</button>
            <button data-wbusy="3" aria-pressed="${writeBusy === 3}">Flowing</button>
          </div>
          <button data-act="toggle-wbeats">${writeBeats}/4</button>
          <button data-act="toggle-wacoustic" aria-pressed="${writeAcoustic}">${writeAcoustic ? 'Acoustic (no bends)' : 'Electric'}</button>
        </div>
        <button data-act="new-variation">New variation</button>
      </div>
    </section>

    <div class="discover-card">
      <div class="card-meta">
        <div>
          <div class="card-kicker">${esc(draftLick.touchstone)} · Key of ${esc(keyName(draftLick.key))} · ${draftLick.beats}/4</div>
          <h2 class="card-title">${esc(draftLick.title)}</h2>
        </div>
        ${homeKeyButton(draftLick)}
        <div class="deck-group">
          <button class="primary" data-role="play-btn" data-idle-label="Play" data-act="play">${engine.isPlaying() ? 'Stop' : 'Play'}</button>
          ${melodyButton(draftLick)}
          <button class="sage" data-act="save-draft">Save to Repertoire</button>
          <button data-act="practice-draft">Practice →</button>
        </div>
      </div>
      <div class="tab-box"><div class="tab-scroll" id="write-tab"></div></div>
    </div>
  `;

  activeSheet = new TabSheet($('#write-tab', stage));
  activeSheet.update({
    bars: playingBars(draftLick), layoutBars: draftLick.bars,
    spans: spansOf(draftLick.chords, draftLick.beats),
    key: draftLick.key,
    beats: draftLick.beats,
    selectedBar: null,
    selectedNote: null,
    loop: null,
    interactive: false,
  });
}

function loadDraft(line: Lick): void {
  draftSource = draftLick = line;
  writeChordText = writeChords(line.chords, line.key);
  writeStyle = line.wish.style;
  writeBusy = line.wish.busy;
  writeBeats = line.beats;
  writeAcoustic = line.wish.acoustic;
}

function runPrompt(text: string): void {
  writePromptText = text;
  if (!text) return;
  if (/https?:\/\/|youtu\.be|spotify:/i.test(text)) {
    toast('Describe the phrasing, or use Bring a line for tab or your own recording.');
    return;
  }
  stopAllAudio();
  const res = interpretPlainRequest(text, { tonic: prefs.homeTonic, minor: false }, writeChordText);
  if (res.routine) {
    prefs.routines = [res.routine, ...prefs.routines].slice(0, 12);
    persist();
    activeRoutine = { routine: res.routine, stepIndex: 0 };
    view = 'practice';
    renderShell();
    applyRoutineStep();
  } else if (res.lick) {
    loadDraft(res.lick);
    renderMain();
  }
  toast(res.summary);
}

function regenerateDraft(): void {
  const curKey = { tonic: prefs.homeTonic, minor: false };
  const parsed = readChords(writeChordText, curKey);
  if (parsed.bad.length || !parsed.bars.length) {
    toast(parsed.bad.length ? `Could not read chord "${parsed.bad[0]}".` : 'Enter at least one chord.');
    return;
  }
  const bars = parsed.bars.slice(0, 16);
  const key = /[A-Ga-g]/.test(writeChordText) ? guessKey(bars) : curKey;
  const wish = { style: writeStyle, busy: writeBusy, where: 'middle' as const, acoustic: writeAcoustic, room: false };
  const seed = Math.floor(Math.random() * 1e9);
  const written = writeBars(
    bars,
    key,
    writeBeats,
    wish,
    bars.map((_, i) => ({ seed: seed + i * 3137, notes: [] })),
  );
  draftLick = {
    id: `custom-${Date.now().toString(36)}`,
    title: `${writeStyle === 'mix' ? 'Acoustic Line' : writeStyle[0].toUpperCase() + writeStyle.slice(1)} over ${writeChords(bars.slice(0, 4), key)}`,
    subtitle: 'Generated over your chord changes',
    touchstone: writeStyle === 'fiddle' ? 'Fiddle on guitar' : 'Custom acoustic',
    teaches: 'Open in Practice to loop bars, slow down, or tweak individual notes.',
    length: bars.length >= 8 ? 'solo' : bars.length >= 5 ? 'long' : 'short',
    defaultVoice: writeStyle === 'fiddle' ? 'violin' : 'steel',
    key,
    beats: writeBeats,
    tempo: writeStyle === 'chromatic' ? 104 : writeStyle === 'fiddle' ? 92 : writeBusy === 1 ? 70 : 78,
    chords: bars,
    bars: written,
    wish,
    skills: [writeStyle, 'Voice leading'],
    features: [`skill:${writeStyle}`, 'voice:guitar'],
    custom: true,
    createdAt: Date.now(),
  };
  draftSource = draftLick;
  refreshAudio();
  renderMain();
}

/* ---------- Modals: Sound Audition & Engine, Repertoire Picker ---------- */

function openSoundModal(): void {
  const modal = $<HTMLDialogElement>('#modal');
  const s = { ...prefs.sound, voice: selectedVoice() };
  const f = prefs.footswitch;
  const liveVoices = engine.getStudioBridgeVoices();
  const bridgeStatus = !s.studioEndpoint
    ? 'Optional. Connect a Mac with a saved instrument to render studio takes.'
    : liveVoices.length
      ? `Connected · ${liveVoices.join(', ')}. Each tempo and key needs its own take.`
      : 'Bridge offline. Only previously saved studio takes are available.';

  modal.innerHTML = `
    <div class="sheet-head">
      <h2>Sound &amp; Controls</h2>
      <button class="ghost" data-act="close-modal">Done</button>
    </div>

    <section class="offline" aria-live="polite"></section>
    <div class="sheet-section">
      <h3>Practice voice</h3>
      <button class="voice-option" data-set-voice="connected" aria-pressed="${s.voice === 'connected'}">
        <span><strong>Connected nylon</strong><small>Soft pull-offs, flowing slides and a lighter touch</small></span>
        <span>${s.voice === 'connected' ? 'Active' : 'Use'}</span>
      </button>
      <button class="voice-option" data-set-voice="picked" aria-pressed="${s.voice === 'picked'}">
        <span><strong>Picked nylon</strong><small>Individual pick attacks on each string</small></span>
        <span>${s.voice === 'picked' ? 'Active' : 'Use'}</span>
      </button>
      <button class="voice-option" data-set-voice="electric" aria-pressed="${s.voice === 'electric'}">
        <span><strong>Clean electric</strong><small>Gretsch Anniversary · alternate pick attacks</small></span>
        <span>${s.voice === 'electric' ? 'Active' : 'Use'}</span>
      </button>
      <button class="voice-option" data-set-voice="fingerstyle" aria-pressed="${s.voice === 'fingerstyle'}">
        <span><strong>Fingerstyle nylon</strong><small>Meta nylon guitar · recorded on each string</small></span>
        <span>${s.voice === 'fingerstyle' ? 'Active' : 'Use'}</span>
      </button>
      ${localApp && s.studioEndpoint ? (['guitar','violin'] as const)
        .filter(name => liveVoices.includes(name) || !liveVoices.length)
        .map(name => {
          const id = name === 'guitar' ? 'studio' : 'violin';
          return `<button class="voice-option" data-set-voice="${id}" aria-pressed="${s.voice === id}">
            <span><strong>${voiceLabel(id)}</strong><small>Rendered on your Mac</small></span>
            <span>${s.voice === id ? 'Active' : 'Use'}</span>
          </button>`;
        }).join('') : ''}
      <button class="voice-option" data-act="playing-noises" aria-pressed="${s.playingNoises}">
        <span><strong>Playing noises</strong><small>Pick, finger lift and string shifts</small></span>
        <span>${s.playingNoises?'On':'Off'}</span>
      </button>
      <div id="noise-controls" ${s.playingNoises?'':'hidden'}>
        <label class="field-label" for="noise-level">Noise level · ${Math.round(s.noiseLevel*100)}%</label>
        <input id="noise-level" type="range" min="0" max="1" step=".05" value="${s.noiseLevel}" />
      </div>
      <small class="noise-credit">Karoryfer Black and Green Guitars · Brian Wood · CC0</small>
      <label class="field-label" for="backing-vol">Chord backing level (${Math.round(s.backingLevel * 100)}%)</label>
      <input id="backing-vol" type="range" min="0" max="0.7" step="0.05" value="${s.backingLevel}" />
    </div>
    ${localApp && !bovoPlayer ? `<details class="sheet-section studio-controls" ${s.studioEndpoint ? 'open' : ''}>
      <summary>Mac studio</summary>
      <p style="margin:0;font-size:13.5px;color:var(--ink-soft)">${esc(bridgeStatus)}</p>
      <div class="prompt-row">
        <input id="bridge-url" class="text-input" placeholder="http://your-mac.local:8787" value="${esc(s.studioEndpoint)}" />
        <button data-act="test-bridge">Connect</button>
      </div>
      <div class="deck-group">
        <button data-act="sync-offline-cache" ${liveVoices.length ? '' : 'disabled'}>Save full-speed takes with chords</button>
      </div>
    </details>` : ''}

    <div class="sheet-section">
      <h3>Bluetooth Footswitch &amp; Keyboard</h3>
      <div class="kbd-list">
        <div><kbd>${esc(f.play)}</kbd> / <kbd>Space</kbd> Play / Stop</div>
        <div><kbd>→</kbd> Next piece</div>
        <div><kbd>${esc(f.slower)}</kbd> Slower 5%</div>
        <div><kbd>${esc(f.clean.toUpperCase())}</kbd> Clean rep (+tempo)</div>
        <div><kbd>${esc(f.miss.toUpperCase())}</kbd> Missed rep (−tempo)</div>
        <div><kbd>${esc(f.loop.toUpperCase())}</kbd> Loop bar</div>
        <div><kbd>${esc(f.record.toUpperCase())}</kbd> Record acoustic mic</div>
        <div><kbd>${esc(f.earToggle.toUpperCase())}</kbd> Toggle Ear-first</div>
        <div><kbd>−</kbd> <kbd>+</kbd> Transpose key</div>
      </div>
    </div>

    <div class="sheet-section">
      <h3>Private Device Backup</h3>
      <p style="margin:0;font-size:13.5px;color:var(--ink-soft)">Back up your saved licks, preferences and progress. Audio stays in this browser. Use Save file in Takes to keep a separate copy before clearing website data.</p>
      <div class="deck-group">
        <button data-act="export-backup">Export Private Backup</button>
        <button data-act="import-backup">Import Backup</button>
      </div>
    </div>
  `;
  void mountOffline($('.offline', modal), () => savePreferences(prefs));
  if (!modal.open) modal.showModal();
}

function openRepertoireModal(): void {
  const modal = $<HTMLDialogElement>('#modal');
  const list = reviewQueue ?? practiceList();
  const shelf = reviews();
  const other = allCatalog().filter(l => !list.some(p => p.id === l.id));

  modal.innerHTML = `
    <div class="sheet-head">
      <h2>Choose a piece</h2>
      <button class="ghost" data-act="close-modal">Done</button>
    </div>
    ${shelf.saved.length ? `<button class="voice-option set-option" data-act="repertoire">
      <span><strong>Repertoire</strong><small>${shelf.due.length} due today · ${shelf.saved.length} saved</small></span>
      ${icon('next')}
    </button>` : ''}
    <button class="voice-option set-option" data-act="bring-line">
      <span><strong>Bring a line</strong><small>My tab, notes, MIDI or solo recording</small></span><span>＋</span>
    </button>
    <button class="voice-option set-option" data-act="play-set" aria-pressed="${autoNext}" ${!reviewQueue && list.length < 2 ? 'disabled' : ''}>
      <span><strong>${autoNext ? 'Stop hands-free set' : 'Play hands-free from here'}</strong><small>Three repetitions each · ${reviewQueue ? sessionMix?'Daily session':'Due today' : list.length + ' pieces · one trip through the list'}</small></span>
      <span>${autoNext ? 'Stop' : 'Play'}</span>
    </button>
    <div style="display:flex;flex-direction:column;gap:8px">
      ${[...list, ...other]
        .map((l) => {
          const p = prefs.progress[l.id];
          const certs = p ? certifiedKeys(p) : 0;
          return `<button class="voice-option" data-pick-practice="${esc(l.id)}">
            <span><strong>${p?.shelf === 'favourite' ? '★ ' : ''}${esc(l.title)}</strong><small>${esc(l.touchstone)} · ${certs}/3 keys clean</small></span>
            <span>Open</span>
          </button>`;
        })
        .join('')}
    </div>
  `;
  modal.showModal();
}

function startSmartFingerSession(): void {
  const routine = interpretPlainRequest(
    '20 minute practice routine: arpeggio warm-up, sixths and thirds through changes, three keys, and ear check',
    { tonic: prefs.homeTonic, minor: false },
  ).routine!;
  activeRoutine = { routine, stepIndex: 0 };
  applyRoutineStep();
}

function applyRoutineStep(): void {
  if (!activeRoutine) return;
  const st = activeRoutine.routine.steps[activeRoutine.stepIndex];
  if (st.kind === 'discover') {
    view = 'discover';
    activeRoutine = null;
    toast('Routine complete — swipe a fresh idea in Discover.');
    renderShell();
    return;
  }
  if (st.kind === 'fingers' && st.style) {
    const res = interpretPlainRequest(`${st.style} over 1 5 6m 4`, { tonic: prefs.homeTonic, minor: false });
    if (res.lick) openInPractice(res.lick, { ear: st.earFirst });
  } else if (st.kind === 'transpose') {
    tryPracticeKey(practiceLick.key.tonic + (st.keyShift ?? 5));
  } else if (st.kind === 'ear') {
    earFirst = true;
    practiceSpeedPct = st.tempoPct ?? 70;
    renderMain();
  } else {
    renderMain();
  }
}

/* ---------- Global Event Delegation ---------- */

document.addEventListener('click', async (e) => {
  const target = (e.target as Element).closest<HTMLElement>(
    '[data-nav],[data-filter],[data-swipe],[data-act],[data-open-lick],[data-practice-shift],[data-speed],[data-mode],[data-note-edit],[data-bar-edit],[data-wstyle],[data-wbusy],[data-example],[data-set-voice],[data-pick-practice]',
  );
  if (!target) {
    const modal = document.getElementById('modal') as HTMLDialogElement | null;
    if (modal && e.target === modal) modal.close();
    return;
  }

  if (coach && !target.dataset.act?.startsWith('listen-')) {
    closeListening();
    renderMain();
  }
  if (target.dataset.nav) {
    stopAllAudio();
    leaveSet();
    undoSwipe = undefined;
    if (target.dataset.nav === 'practice' && patternInfo(practiceOriginId)) {
      openInPractice(lastStandard);
      return;
    }
    view = target.dataset.nav as View;
    if (view === 'discover') {
      cardHeardSec = 0;
      if (discoverFilter === 'repertoire') discoverFilter = 'for-you';
    }
    renderShell();
    window.scrollTo(0, 0);
    return;
  }

  if (target.dataset.filter) {
    resetDiscovery(target.dataset.filter as DiscoverFilter);
    return;
  }

  if (target.dataset.swipe) {
    const top = getDiscoverCards()[0];
    if (top) handleSwipe(top.lick, target.dataset.swipe as SwipeVerdict);
    return;
  }

  if (target.dataset.openLick || target.dataset.act === 'play-lick' || target.dataset.act === 'practice-key') {
    const id = target.dataset.openLick ?? target.dataset.lick;
    const found = allCatalog().find(l => l.id === id);
    if (!found) return;
    activeRoutine = null;
    const shift = target.dataset.shift;
    if (target.dataset.act === 'play-lick' && practiceMode === 'chords') practiceMode = 'both';
    openInPractice(found, { tonic: shift === undefined ? prefs.homeTonic : mod12(found.key.tonic + Number(shift)) });
    if (target.dataset.act === 'play-lick') await togglePlay();
    return;
  }

  if (target.dataset.pickPractice) {
    autoNext = false;
    const found = [...allCatalog(), ...PATTERNS].find(l => l.id === target.dataset.pickPractice);
    ($<HTMLDialogElement>('#modal')).close();
    if (found) openInPractice(found);
    return;
  }

  if (target.dataset.practiceShift !== undefined) {
    tryPracticeKey(practiceBaseKey.tonic + Number(target.dataset.practiceShift));
    return;
  }

  if (target.dataset.speed) {
    practiceSpeedPct = Math.max(25, Math.min(ramp ? 95 : 130, practiceSpeedPct + Number(target.dataset.speed)));
    if (ramp && !engine.isPlaying()) {
      prefs.rampStart = practiceSpeedPct;
      persist();
    }
    refreshAudio();
    renderMain();
    return;
  }

  if (target.dataset.mode) {
    if (melody && melodyActive(practiceLick)) melody.mode = target.dataset.mode as PlayMode;
    else practiceMode = target.dataset.mode as PlayMode;
    refreshAudio();
    renderMain();
    return;
  }

  if (target.dataset.noteEdit && selectedNote && selectedBar !== null) {
    const bar = practiceLick.bars[selectedBar];
    const idx = bar.notes.indexOf(selectedNote);
    const chord = spanAt(spansOf(practiceLick.chords, practiceLick.beats), selectedNote.at).chord;
    const op = target.dataset.noteEdit;
    let updated: NoteEvent | null = selectedNote;
    if (op === 'up') updated = nudgeNote(selectedNote, 1, chord, practiceLick.key, practiceLick.wish.acoustic);
    else if (op === 'down') updated = nudgeNote(selectedNote, -1, chord, practiceLick.key, practiceLick.wish.acoustic);
    else if (op === 'str-up') updated = shiftNoteStrings(selectedNote, 1, practiceLick.wish.acoustic);
    else if (op === 'str-down') updated = shiftNoteStrings(selectedNote, -1, practiceLick.wish.acoustic);
    else if (op === 'art') {
      const cycle = [undefined, 'hammer', 'pull', 'slide'] as const;
      const nextArt = cycle[(cycle.indexOf(selectedNote.how as (typeof cycle)[number]) + 1) % cycle.length];
      updated = { ...selectedNote, how: nextArt };
    } else if (op === 'longer') {
      updated = { ...selectedNote, d: Math.min((selectedBar + 1) * practiceLick.beats - selectedNote.at, selectedNote.d + 0.5) };
    } else if (op === 'shorter') {
      updated = { ...selectedNote, d: Math.max(0.5, selectedNote.d - 0.5) };
    } else if (op === 'remove') {
      updated = null;
    }

    if (updated === null) {
      bar.notes.splice(idx, 1);
      selectedNote = null;
    } else {
      bar.notes[idx] = updated;
      selectedNote = updated;
      if (!engine.isPlaying()) void engine.previewNote(updated, practiceVoice).catch(e => toast(e.message));
    }
    bar.kept = true;
    savePracticeEdit();
    refreshAudio();
    renderMain();
    return;
  }

  if (target.dataset.barEdit && selectedBar !== null) {
    const op = target.dataset.barEdit;
    if (op === 'loop') {
      autoNext = false;
      if (loopBars && loopBars[0] <= selectedBar && loopBars[1] > selectedBar) loopBars = null;
      else if (loopBars) loopBars = [Math.min(loopBars[0], selectedBar), Math.max(loopBars[1], selectedBar + 1)];
      else loopBars = [selectedBar, selectedBar + 1];
      refreshAudio();
    } else if (op === 'rewrite') {
      practiceLick.bars[selectedBar] = { seed: Math.floor(Math.random() * 1e9), notes: [] };
      practiceLick.bars = writeBars(
        practiceLick.chords,
        practiceLick.key,
        practiceLick.beats,
        practiceLick.wish,
        practiceLick.bars,
        [selectedBar],
      );
      savePracticeEdit();
      refreshAudio();
    } else if (op === 'hold') {
      practiceLick.bars[selectedBar].kept = !practiceLick.bars[selectedBar].kept;
      savePracticeEdit();
    } else if (op === 'clear-sel') {
      selectedBar = null;
    }
    renderMain();
    return;
  }

  if (target.dataset.wstyle) {
    writeStyle = target.dataset.wstyle as LineStyle;
    regenerateDraft();
    return;
  }
  if (target.dataset.wbusy) {
    writeBusy = Number(target.dataset.wbusy) as 1 | 2 | 3;
    regenerateDraft();
    return;
  }
  if (target.dataset.example) {
    runPrompt(target.dataset.example);
    return;
  }

  if (target.dataset.setVoice) {
    const v = target.dataset.setVoice as VoiceId;
    prefs.sound.voice = v;
    practiceVoice = v;
    engine.setSoundConfig(prefs.sound);
    persist();
    refreshAudio();
    renderMain();
    openSoundModal();
    const btn = document.querySelector<HTMLElement>('.sound-btn');
    if (btn) btn.innerHTML = `<span class="sound-dot"></span>${esc(voiceLabel(v))}`;
    return;
  }

  const act = target.dataset.act;
  if (!act) return;

  switch (act) {
    case 'playing-noises': {
      const on=prefs.sound.playingNoises=!prefs.sound.playingNoises;
      target.setAttribute('aria-pressed',String(on));
      target.lastElementChild!.textContent=on?'On':'Off';
      $('#noise-controls').hidden=!on;
      engine.setSoundConfig(prefs.sound);
      persist();
      break;
    }
    case 'patterns':
      leaveSet();
      openInPractice(lastPattern);
      break;
    case 'pattern-pos':
    case 'pattern-line': {
      const p = patternInfo(practiceOriginId)!;
      const i = Number(target.dataset.index);
      openPattern(p.mode, act==='pattern-pos'?i:p.pos, act==='pattern-line'?i:p.line, practiceLick.key.tonic);
      break;
    }
    case 'pattern-save': {
      const prev = prefs.progress[practiceOriginId] ?? createProgress(practiceOriginId,'practice');
      prefs.progress[practiceOriginId] = {...prev,shelf:'repertoire',dueAt:Date.now(),updatedAt:Date.now()};
      persist();
      renderMain();
      break;
    }
    case 'tools':
      toolsOpen = !toolsOpen;
      target.setAttribute('aria-expanded', String(toolsOpen));
      $('.tools').hidden = !toolsOpen;
      if (toolsOpen) $('.tools').scrollIntoView({ block: 'nearest' });
      break;
    case 'listen-calibrate':
      beginListening(true);
      break;
    case 'listen':
    case 'listen-again':
      beginListening();
      break;
    case 'listen-stop':
      stopListening();
      break;
    case 'listen-done':
      closeListening();
      renderMain();
      break;
    case 'listen-lock':
      locked = !locked;
      target.setAttribute('aria-pressed', String(locked));
      target.textContent = locked ? 'Locked' : 'Lock tempo';
      break;
    case 'listen-clean':
    case 'listen-miss':
      overrideGrade(act === 'listen-clean');
      break;
    case 'repertoire':
      showDiscovery('repertoire');
      break;
    case 'session': {
      const likes=likedLines(prefs,allCatalog());
      const day=new Date();
      const seed=target.dataset.lick ? likes.find(l=>l.id===target.dataset.lick) : likes[day.getDate()%likes.length];
      if (!seed) break;
      const queue=dailySession(seed,likes,day);
      leaveSet();
      sessionMix=practiceMode;
      activeRoutine=null;
      melody=undefined;
      ramp=false;
      practiceMode='both';
      autoNext=true;
      openInPractice(seed,{reviews:queue});
      await togglePlay();
      break;
    }
    case 'save-blend': {
      if (!sessionMix || practiceOriginId!==reviewQueue?.at(-1)?.id) break;
      const copy=structuredClone(practiceSource);
      copy.custom=true;
      copy.title=reviewQueue![0].title+' · '+new Date().toLocaleDateString(undefined,{month:'short',day:'numeric'});
      if (!prefs.customLicks.some(l=>l.id===copy.id)) prefs.customLicks.unshift(copy);
      prefs.progress[copy.id]={...(prefs.progress[copy.id]??createProgress(copy.id)),shelf:'repertoire'};
      persist();
      renderMain();
      toast('Saved to Repertoire.');
      break;
    }
    case 'play-review':
    case 'play-due': {
      const queue = reviews().due.map(r => r.lick);
      const first = act === 'play-due' ? queue[0] : queue.find(l => l.id === target.dataset.lick);
      if (!first) { renderMain(); break; }
      activeRoutine = null;
      melody = undefined;
      // Individual taps loop until Next. Play all advances hands-free.
      autoNext = act === 'play-due';
      if (practiceMode === 'chords') practiceMode = 'both';
      openInPractice(first, { reviews: queue });
      await togglePlay();
      break;
    }
    case 'play':
      await togglePlay();
      break;
    case 'undo-swipe':
      undoSwipe?.();
      break;
    case 'score-prev':
    case 'score-next':
      stopAllAudio();
      refreshPlayButtons();
      activeSheet?.movePage(act === 'score-prev' ? -1 : 1);
      break;
    case 'players':
      openPlayers(target.dataset.player??'');
      break;
    case 'open-taste':
    case 'cancel-reset':
      openTaste();
      break;
    case 'reset-taste':
      openTaste(true);
      break;
    case 'confirm-reset':
      prefs.tasteWeights = {};
      prefs.tasteCount = 0;
      undoSwipe = undefined;
      moreLines = [];
      cardHeardSec = 0;
      persist();
      renderMain();
      openTaste();
      break;
    case 'toggle-variations':
      prefs.freshVariations = !prefs.freshVariations;
      if (!prefs.freshVariations) moreLines = [];
      undoSwipe = undefined;
      persist();
      renderMain();
      openTaste();
      break;
    case 'review-again':
      skipped.clear();
      replayReviewed = true;
      undoSwipe = undefined;
      renderMain();
      startCard();
      break;
    case 'more-lines':
      prefs.freshVariations = true;
      persist();
      resetDiscovery('for-you');
      break;
    case 'toggle-melody': {
      const { lick } = currentLickForPlayback();
      if (!hasHarmony(lick.bars)) break;
      const scroll = $('#stage .tab-scroll').scrollTop;
      if (melodyActive(lick)) {
        melody = undefined;
        // Returning to a muted lead would make Add harmony sound like a backing track.
        if (view === 'practice' && practiceMode === 'chords') practiceMode = 'lead';
      } else {
        melody = { id: lick.id, mode: 'lead' };
      }
      if (selectedNote) selectedNote = selectedBar = null;
      refreshAudio();
      renderMain();
      const tab = document.querySelector('#stage .tab-scroll');
      if (tab) tab.scrollTop = scroll;
      document.querySelector<HTMLButtonElement>('[data-act="toggle-melody"]')?.focus({ preventScroll: true });
      break;
    }
    case 'card-backing': {
      const card = getDiscoverCards()[0]?.lick;
      if (melody && card && melodyActive(card)) melody.mode = melody.mode === 'both' ? 'lead' : 'both';
      else cardBacking = !cardBacking;
      refreshAudio();
      renderMain();
      break;
    }
    case 'card-speed':
      cardSpeedPct = cardSpeedPct === 100 ? 75 : 100;
      refreshAudio();
      renderMain();
      break;
    case 'open-card-practice': {
      const top = getDiscoverCards()[0];
      if (top) { practiceMode = cardBacking ? 'both' : 'lead'; openInPractice(top.lick); }
      break;
    }
    case 'ramp':
      ramp = !ramp;
      if (ramp) practiceSpeedPct = prefs.rampStart;
      passNumber = 1;
      refreshAudio();
      renderMain();
      break;
    case 'next-piece': {
      const list = reviewQueue ?? practiceList();
      const index = list.findIndex(l => l.id === practiceOriginId) + 1;
      if (reviewQueue && index >= list.length) return finishReviews();
      const next = list[index % list.length];
      const resume = engine.isPlaying();
      openInPractice(next, { ear: earFirst, reviews: reviewQueue });
      if (resume) await togglePlay();
      break;
    }
    case 'play-set':
      $<HTMLDialogElement>('#modal').close();
      stopAllAudio();
      autoNext = !autoNext;
      loopBars = null;
      selectedNote = selectedBar = null;
      renderMain();
      if (autoNext) await togglePlay();
      break;
    case 'toggle-ear':
      earFirst = !earFirst;
      if (earFirst && !ramp && practiceSpeedPct > 80) { practiceSpeedPct = 75; refreshAudio(); }
      renderMain();
      break;
    case 'reveal-ear':
      earFirst = false;
      renderMain();
      break;
    case 'clear-loop':
      loopBars = null;
      refreshAudio();
      renderMain();
      break;
    case 'rep-clean':
    case 'rep-miss': {
      const clean = act === 'rep-clean';
      const shiftNow = practiceShift();
      const prevProg = prefs.progress[practiceOriginId] ?? createProgress(practiceOriginId, 'practice');
      const res = recordPracticeRep(prevProg, shiftNow, clean, practiceSpeedPct);
      const solo = melodyActive(practiceLick);
      if (!solo) {
        prefs.progress[practiceOriginId] = res.next;
        persist();
      }
      // A grade during the three plays must not restart the pass counter.
      // Keep this take at its actual tempo and use the saved speed next time.
      if (reviewQueue && autoNext && engine.isPlaying() && !solo) {
        toast(`${clean ? 'Clean' : 'Miss'} · ${res.newTempoPct}% next time`);
        renderMain();
        break;
      }
      practiceSpeedPct = ramp ? Math.min(100, res.newTempoPct) : res.newTempoPct;
      if (solo) {
        toast(`Melody · ${practiceSpeedPct}% · Add harmony to earn a clean rep.`);
      } else if (res.suggestTightLoop && !ramp && !autoNext && !loopBars && practiceLick.bars.length > 2) {
        loopBars = [0, Math.ceil(practiceLick.bars.length / 2)];
        toast(`Slowed to ${res.newTempoPct}% and looped first half.`);
      } else if (res.fullyMasteredNow) {
        toast('Learned in all 3 keys!');
      } else if (res.keyCertifiedNow) {
        toast(`Key of ${keyName(practiceLick.key)} certified! Try the next key chip.`);
      } else {
        toast(clean ? `Clean · ${practiceSpeedPct}%` : `Dropped to ${practiceSpeedPct}%.`);
      }
      refreshAudio();
      renderMain();
      break;
    }
    case 'record':
      await toggleRecording();
      break;
    case 'open-takes':
      stopAllAudio();
      refreshPlayButtons();
      openTakes($<HTMLDialogElement>('#modal'), updateTakeControls, view === 'practice' ? practiceLick : undefined);
      break;
    case 'compare-orig':
      await togglePlay();
      break;
    case 'compare-mine':
    case 'compare-b2b': {
      const take = latestTake(practiceOriginId, practiceLick.key);
      const stopping = !!playingTake;
      stopAllAudio();
      refreshPlayButtons();
      if (stopping || !take) break;
      const request = audioRequest;
      try {
        await recorder.playTakes([take], showTakeStage, act === 'compare-b2b' ? makePlan() : undefined);
      } catch {
        if (request === audioRequest) {
          showTakeStage(null);
          toast('Could not play this take. Check the file in Takes.');
        }
      }
      break;
    }
    case 'start-smart-session':
      stopAllAudio();
      leaveSet();
      startSmartFingerSession();
      break;
    case 'routine-next':
      if (activeRoutine) {
        activeRoutine.stepIndex += 1;
        if (activeRoutine.stepIndex >= activeRoutine.routine.steps.length) {
          activeRoutine = null;
          toast('Practice session complete.');
          renderMain();
        } else {
          applyRoutineStep();
        }
      }
      break;
    case 'routine-stop':
      activeRoutine = null;
      renderMain();
      break;
    case 'open-sound':
      openSoundModal();
      break;
    case 'test-bridge': {
      const inp = document.getElementById('bridge-url') as HTMLInputElement | null;
      prefs.sound.studioEndpoint = inp?.value.trim() ?? prefs.sound.studioEndpoint;
      engine.setSoundConfig(prefs.sound);
      persist();
      const status = await engine.probeStudioBridge(prefs.sound.studioEndpoint);
      if (status.ok) {
        prefs.sound.voice = status.voices.includes('guitar') ? 'studio' : 'violin';
        practiceVoice = prefs.sound.voice;
        engine.setSoundConfig(prefs.sound);
        persist();
        toast(`Connected Studio Bridge (${status.voices.join(', ')})`);
      } else {
        if (!prefs.sound.studioEndpoint && ['studio','violin'].includes(prefs.sound.voice)) {
          prefs.sound.voice = practiceVoice = 'connected';
          engine.setSoundConfig(prefs.sound);
          persist();
        }
        toast(prefs.sound.studioEndpoint ? 'Could not reach Studio Bridge at that URL.' : 'Disconnected.');

      }
      refreshAudio();
      renderMain();
      openSoundModal();
      const btn = document.querySelector<HTMLElement>('.sound-btn');
      if (btn) btn.innerHTML = `<span class="sound-dot"></span>${esc(voiceLabel(prefs.sound.voice))}`;
      break;
    }
    case 'sync-offline-cache': {
      const catalog = allCatalog();
      const targetLicks = catalog.filter((l) => prefs.progress[l.id] || STARTER_REPERTOIRE.slice(0, 6).some((s) => s.id === l.id));
      toast(`Caching ${targetLicks.length} studio renders to iPad...`);
      let done = 0;
      for (const l of targetLicks) {
        const transposed = transposeLickToTonic(l, prefs.homeTonic);
        const ok = await engine.cacheStudioPlan({
          notes: transposed.bars.flatMap((b) => b.notes),
          spans: spansOf(transposed.chords, transposed.beats),
          beats: transposed.beats,
          loop: [0, transposed.chords.length * transposed.beats],
          tempo: transposed.tempo,
          mode: 'both',
          voice: prefs.sound.voice === 'violin' ? 'violin' : 'studio',
        });
        if (ok) done++;
      }
      toast(`Cached ${done}/${targetLicks.length} studio tracks for offline iPad use.`);
      break;
    }
    case 'bring-line': {
      stopAllAudio();
      autoNext = false;
      refreshPlayButtons();
      openLineEditor($<HTMLDialogElement>('#modal'), view === 'practice' ? practiceLick : draftLick, line => {
        loadDraft(structuredClone(line));
        practiceMode = 'lead';
        activeRoutine = null;
        openInPractice(line, { tonic: line.key.tonic });
        if (!ramp) practiceSpeedPct = 100;
        refreshTempo();
      });
      break;
    }
    case 'open-repertoire':
      openRepertoireModal();
      break;
    case 'close-modal':
      ($<HTMLDialogElement>('#modal')).close();
      break;
    case 'run-prompt':
      runPrompt($<HTMLInputElement>('#plain-prompt').value.trim());
      break;
    case 'set-home-key':
      setHomeTonic((view === 'practice' ? practiceLick : draftLick).key.tonic);
      break;
    case 'apply-chords': {
      const inp = document.getElementById('chord-box') as HTMLInputElement | null;
      writeChordText = inp?.value.trim() || writeChordText;
      regenerateDraft();
      break;
    }
    case 'new-variation':
      regenerateDraft();
      break;
    case 'toggle-wbeats':
      writeBeats = writeBeats === 4 ? 3 : 4;
      regenerateDraft();
      break;
    case 'toggle-wacoustic':
      writeAcoustic = !writeAcoustic;
      regenerateDraft();
      break;
    case 'save-draft': {
      const saved = structuredClone(draftLick);
      prefs.customLicks = [saved, ...prefs.customLicks.filter((l) => l.id !== saved.id)];
      const prev = prefs.progress[saved.id];
      // A line already practised (shelf 'practice') or set aside ('later') moves to Repertoire.
      // A loved line stays a favourite, which is already part of Repertoire.
      if (!prev) prefs.progress[saved.id] = createProgress(saved.id, 'repertoire');
      else if (prev.shelf !== 'repertoire' && prev.shelf !== 'favourite') {
        prefs.progress[saved.id] = { ...prev, shelf: 'repertoire', dueAt: Date.now(), updatedAt: Date.now() };
      }
      persist();
      toast('Saved to Repertoire.');
      break;
    }
    case 'practice-draft':
      openInPractice(draftSource, { tonic: draftLick.key.tonic });
      break;
    case 'sync-choices': {
      const modal=$<HTMLDialogElement>('#modal');
      modal.innerHTML=`<div class="sheet-head"><h2>Sync picks</h2><button data-act="close-modal">Done</button></div>
        <p>Send your Discover choices by AirDrop or save them to a private folder in Files. On your other device, open Sync picks and tap Merge file.</p>
        <div class="deck-group"><button class="primary" data-act="send-picks">Share picks</button>
        <button data-act="load-picks">Merge file</button></div>
        <p class="taste-note">Manual transfer · ${prefs.swipes.length} choices. Newer ratings win. Saved licks stay saved. The file includes swipe history and saved Discover variations, without recordings, settings or practice history.</p>
        <p class="taste-note">Use only your own devices. The file is readable by anyone you share it with.</p>`;
      if (!modal.open) modal.showModal();
      break;
    }
    case 'send-picks': {
      const file=new File([shareChoices(prefs)],'Stringwork-picks.json',{type:'application/json'});
      if (navigator.canShare?.({files:[file]})) {
        try { await navigator.share({files:[file]}); break; }
        catch (err) { if ((err as Error).name==='AbortError') break; }
      }
      const a=document.createElement('a');
      a.href=URL.createObjectURL(file);
      a.download=file.name;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      break;
    }
    case 'load-picks': {
      const input=document.createElement('input');
      input.type='file';
      input.accept='.json,application/json';
      input.onchange=async()=>{
        const file=input.files?.[0];
        if (!file) return;
        const modal=$<HTMLDialogElement>('#modal');
        try {
          const text=await file.text();
          const {next,added}=mergeChoices(prefs,text);
          if (!savePreferences(next)) {modal.querySelector('p')!.textContent='Not enough storage. Nothing changed.';return;}
          prefs=next;
          undoSwipe=undefined;
          modal.close();
          showDiscovery('repertoire');
          toast(added?'Merged '+added+' Discover choices.':'Already up to date.');
        } catch {modal.querySelector('p')!.textContent='Choose a Stringwork picks file. Nothing changed.';}
      };
      input.click();
      break;
    }
    case 'export-backup': {
      const blob = new Blob([exportPrivateBackup(prefs)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stringwork-private-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast('Exported private backup JSON.');
      break;
    }
    case 'import-backup': {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/json';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          prefs = importPrivateBackup(await file.text());
          stopAllAudio();
          leaveSet();
          availableVoices(prefs);
          if (bovoPlayer) {
            prefs.sound.studioEndpoint = location.origin;
            prefs.sound.studioToken = '';
          }
          practiceVoice = prefs.sound.voice;
          retunePractice(prefs.homeTonic);
          retuneDraft(prefs.homeTonic);
          persist();
          engine.setSoundConfig(prefs.sound);
          ($<HTMLDialogElement>('#modal')).close();
          toast('Restored private backup.');
          renderShell();
        } catch {
          toast('Invalid backup file.');
        }
      };
      input.click();
      break;
    }
  }
});

// Sound modal live inputs
document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === 'plain-prompt') writePromptText = el.value;
  if (el.id === 'chord-box') writeChordText = el.value;
  if (el.id==='noise-level') {
    prefs.sound.noiseLevel=Number(el.value);
    $('label[for="noise-level"]').textContent='Noise level · '+Math.round(100*Number(el.value))+'%';
    engine.setSoundConfig(prefs.sound);
    persist();
  }
  if (el.id === 'backing-vol') {
    prefs.sound.backingLevel = Number(el.value);
    $("label[for='backing-vol']").textContent = 'Chord backing level (' + Math.round(100 * Number(el.value)) + '%)';
    engine.setSoundConfig(prefs.sound);
    persist();
  }
});

document.addEventListener('change', e => {
  const select = e.target as HTMLSelectElement;
  if (select.id==='more-filters') resetDiscovery(select.value as DiscoverFilter);
  if (select.id === 'pattern-line') {
    const p = patternInfo(practiceOriginId)!;
    openPattern(p.mode,p.pos,Number(select.value),practiceLick.key.tonic);
  }
  if (select.id === 'pattern-mode') {
    const p = patternInfo(practiceOriginId)!;
    openPattern(Number(select.value), p.pos, p.line, practiceLick.key.tonic);
  }
  if ((e.target as HTMLInputElement).id === 'backing-vol') refreshAudio();
});

// Keyboard & Bluetooth Footswitch (AirTurn / PageFlip / Donner) bindings
document.addEventListener('keydown', (e) => {
  const tag = (document.activeElement ?? document.body).tagName;
  if (tag === 'SELECT') return;
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    if (e.key === 'Enter' && (document.activeElement as HTMLElement).id === 'plain-prompt') {
      e.preventDefault();
      document.querySelector<HTMLButtonElement>('[data-act="run-prompt"]')?.click();
    } else if (e.key === 'Enter' && (document.activeElement as HTMLElement).id === 'chord-box') {
      e.preventDefault();
      document.querySelector<HTMLButtonElement>('[data-act="apply-chords"]')?.click();
    }
    return;
  }
  const modal = document.getElementById('modal') as HTMLDialogElement | null;
  if (modal?.open || e.metaKey || e.ctrlKey || e.altKey) return;

  const k = e.key;
  const low = k.toLowerCase();
  const f = prefs.footswitch;

  if (k === ' ' || k === f.play) {
    e.preventDefault();
    void togglePlay();
  } else if (k === 'ArrowRight' && view === 'practice') {
    e.preventDefault();
    document.querySelector<HTMLButtonElement>('[data-act="next-piece"]')?.click();
  } else if (k === f.faster && view === 'practice') {
    e.preventDefault();
    document.querySelector<HTMLButtonElement>('[data-speed="5"]')?.click();
  } else if (k === f.slower) {
    e.preventDefault();
    if (view === 'practice') document.querySelector<HTMLButtonElement>('[data-speed="-5"]')?.click();
  } else if (k === '-' || k === '_') {
    e.preventDefault();
    setHomeTonic(prefs.homeTonic - 1);
  } else if (k === '+' || k === '=') {
    e.preventDefault();
    setHomeTonic(prefs.homeTonic + 1);
  } else if (low === f.clean && view === 'practice') {
    e.preventDefault();
    if (coach) overrideGrade(true);
    else document.querySelector<HTMLButtonElement>('[data-act="rep-clean"]')?.click();
  } else if (low === f.miss && view === 'practice') {
    e.preventDefault();
    if (coach) overrideGrade(false);
    else document.querySelector<HTMLButtonElement>('[data-act="rep-miss"]')?.click();
  } else if (low === f.loop && view === 'practice') {
    e.preventDefault();
    autoNext = false;
    if (selectedBar !== null) {
      // Same as the bar's Loop bar / Clear loop / Loop to here button.
      if (loopBars && loopBars[0] <= selectedBar && loopBars[1] > selectedBar) loopBars = null;
      else if (loopBars) loopBars = [Math.min(loopBars[0], selectedBar), Math.max(loopBars[1], selectedBar + 1)];
      else loopBars = [selectedBar, selectedBar + 1];
    } else if (loopBars) {
      loopBars = null;
    } else {
      loopBars = [0, practiceLick.bars.length];
    }
    refreshAudio();
    renderMain();
  } else if (low === f.record && view === 'practice') {
    e.preventDefault();
    document.querySelector<HTMLButtonElement>('[data-act="record"]')?.click();
  } else if (low === f.earToggle && view === 'practice') {
    e.preventDefault();
    document.querySelector<HTMLButtonElement>('[data-act="toggle-ear"]')?.click();
  }
});

// Battery-friendly 60fps playhead loop (runs only while audio is actively playing)
let rafId = 0;
function startPlayheadLoop(): void {
  if (rafId) return;
  const tick = () => {
    if (!engine.isPlaying()) {
      rafId = 0;
      activeSheet?.movePlayhead(null);
      document.body.classList.remove('player-turn');
      return;
    }
    activeSheet?.movePlayhead(engine.currentBeat());
    document.body.classList.toggle('player-turn', view === 'practice' && engine.isPlayerTurn());
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

window.addEventListener('pagehide', stopListening);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopListening();
  if (document.hidden) {
    recorder.stopRecording();
    updateTakeControls();
  } else void refreshTakeIndex().then(updateTakeControls);
  if (document.hidden && (engine.isPlaying() || playingTake)) {
    stopAllAudio();
    refreshPlayButtons();
  } else if (!document.hidden && startWhenVisible) {
    startWhenVisible = false;
    startCard();
  }
  if (!document.hidden && view === 'discover' && shelfDay !== midnight(Date.now())) renderMain();
});

window.addEventListener('hashchange', () => {
  if (location.hash === '#players') { showDiscovery('for-you'); openPlayers(); }
  if (location.hash === '#patterns') openInPractice(lastPattern);
  if (location.hash === '#practice') {
    if (patternInfo(practiceOriginId)) openInPractice(lastStandard);
    else { stopAllAudio(); view = 'practice'; renderShell(); }
  }
  if (location.hash === '#repertoire') showDiscovery('repertoire');
  if (location.hash === '#discover') showDiscovery('for-you');
  if (location.hash === '#offline') {
    showDiscovery('repertoire');
    openSoundModal();
  }
});

if (initialHash === 'patterns') openInPractice(lastPattern);
else renderShell();
if (initialHash === 'offline') openSoundModal();
if (initialHash === 'players') openPlayers();
void refreshTakeIndex().then(updateTakeControls);

if (prefs.sound.studioEndpoint) void engine.probeStudioBridge();

import { playTakes, stopTakePlayback, recordingState } from '../audio/recorder';
import { comparisonPair, deleteTake, inKey, listTakes, readTake, temporaryTakes, type Take } from '../audio/takes';
import { keyName } from '../core/theory';
import type { Key } from '../core/types';
import { esc } from './html';

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
function stamp(t: Take) {
  const year = new Date(t.recordedAt).getFullYear();
  const suffix = year === new Date().getFullYear() ? '' : ', ' + year;
  return shortDate.format(t.recordedAt) + suffix + ' · ' + time.format(t.recordedAt) + ' · ' + keyName(t.key);
}
const removeIcon = '<svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>';

let index: Take[] = [];
let unavailable = false;
let revision = 0;
function takesFor(id: string) {
  return index.filter(t => t.lickId === id);
}

export async function refreshTakeIndex() {
  const request = ++revision;
  try {
    const entries = await listTakes();
    if (revision !== request) return;
    index = entries;
    unavailable = false;
  } catch {
    if (revision !== request) return;
    index = temporaryTakes();
    unavailable = true;
  }
}

export function takeButton(lickId?: string): string {
  const count = lickId ? takesFor(lickId).length : index.length;
  if (!lickId && !count && !unavailable) return '';
  return `<button class="takes-button" data-act="open-takes" ${recordingState() !== 'idle' ? 'disabled' : ''}>
    ${lickId ? 'Takes' : 'All takes'}${count ? ' · ' + count : ''}</button>`;
}

export function latestTake(id: string, key: Key) {
  return takesFor(id).find(t => inKey(t, key));
}

export function recordPanel(take: Take | undefined, playing: string | null) {
  const state = recordingState();
  if (state !== 'idle') {
    const message = state === 'recording' ? '● Recording' : state === 'requesting' ? 'Waiting for microphone…' : 'Saving take…';
    return `<div class="rec-strip recording" role="status">${message}
      ${state !== 'saving' ? `<button class="clay" data-act="record">${state === 'recording' ? 'Stop recording' : 'Cancel'}</button>` : ''}
    </div>`;
  }
  if (!take) return '';
  return `<div class="rec-strip">
    <div class="take-caption">${take.temporary ? '<strong>Unsaved · Export from Takes</strong>' : 'Latest take'} · ${stamp(take)}</div>
    <div class="deck-group">
      <button data-act="compare-orig">Original</button>
      <button data-act="compare-mine" aria-pressed="${playing === take.id}">${playing === take.id ? 'Stop' : 'Mine'}</button>
      <button data-act="compare-b2b" aria-pressed="${playing === 'original'}">${playing === 'original' ? 'Stop' : 'Back-to-Back'}</button>
    </div>
  </div>`;
}

async function download(take: Take) {
  const file = new Blob([await readTake(take.id)], { type: take.mime });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  const ext = take.mime.includes('mp4') ? 'm4a' : take.mime.includes('ogg') ? 'ogg' : 'webm';
  const local = new Date(take.recordedAt);
  const date = new Date(take.recordedAt - local.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  link.download = `${take.title} - ${keyName(take.key)} - ${date}.${ext}`.replace(/[:/]/g, '-');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

interface Song { id: string; title: string; key: Key }

// Keep one lick in view at a time. The global picker also finds takes for
// lines practiced without a Like or no longer present in an imported backup.
export function openTakes(dialog: HTMLDialogElement, onChange: () => void, song?: Song) {
  const panel = document.createElement('section');
  panel.className = 'take-library';
  dialog.replaceChildren(panel);
  let id = song?.id ?? index[0]?.lickId;
  let playing: string | null = null;
  let pairPlaying = false;
  let request = 0;
  let items: Take[] = [];
  let pair: string[] = [];

  function reset() {
    items = takesFor(id);
    const key = song?.key ?? items[0]?.key;
    pair = key ? comparisonPair(items, key)?.map(t => t.id) ?? [] : [];
  }
  function draw() {
    const songs = new Map(index.map(t => [t.lickId, t.title]));
    const picker = (pos: number) => `<label><span>${pos + 1}</span>
      <select aria-label="${pos ? 'Second' : 'First'} take" data-slot="${pos}">
        ${items.map(t => `<option value="${esc(t.id)}" ${t.id === pair[pos] ? 'selected' : ''}>${stamp(t)} · ${t.durationSec.toFixed(1)}s</option>`).join('')}
      </select></label>`;
    panel.innerHTML = `
      <div class="sheet-head"><h2>My takes</h2><button class="ghost" data-act="close-modal">Done</button></div>
      ${song ? `<h3>${esc(song.title)}</h3>` : songs.size ? `<select aria-label="Recorded lick" data-song>
        ${Array.from(songs, ([key, title]) => `<option value="${esc(key)}" ${key === id ? 'selected' : ''}>${esc(title)}</option>`).join('')}
      </select>` : ''}
      <p class="take-private">Only in this browser. Save a file to keep a separate copy.</p>
      <div class="take-alert" role="alert">${unavailable ? 'Device storage unavailable. Export any unsaved audio before leaving.' : ''}</div>
      ${!items.length && !unavailable ? '<p>Tap Record Me in Practice to keep your first take.</p>' : ''}
      ${pair.length ? `<div class="take-pair">${picker(0)}${picker(1)}
        <button class="primary" data-pair>Play both</button>
      </div>` : ''}
      <div class="take-status" role="status"></div>
      ${items.map(t => `<article data-take="${esc(t.id)}">
        <button class="take-play" data-listen>
          <span>${stamp(t)}</span><small>${Math.round(t.tempo)} bpm · ${t.durationSec.toFixed(1)}s</small>
          <span class="wave-bars" aria-hidden="true">${t.peaks.map(p => `<i style="height:${Math.max(10, p * 100)}%"></i>`).join('')}</span>
          <b>Play</b>
        </button>
        <div class="take-tools">
          ${t.temporary ? '<strong>Unsaved</strong>' : ''}
          <button class="ghost" data-download>Save file</button>
          <button class="ghost" data-delete aria-label="Delete take from ${stamp(t)}">${removeIcon}</button>
        </div>
        <div class="take-confirm" hidden>Delete this take?
          <button data-cancel>Cancel</button><button class="clay" data-remove>Delete</button>
        </div>
      </article>`).join('')}`;
  }
  function showPlaying(takeId: string | null) {
    playing = takeId;
    const both = panel.querySelector('[data-pair]');
    if (both) both.textContent = playing && pairPlaying ? 'Stop' : 'Play both';
    panel.querySelectorAll<HTMLElement>('[data-take]').forEach(row => {
      const active = row.dataset.take === playing;
      row.querySelector('b')!.textContent = active ? 'Stop' : 'Play';
      row.querySelector('[data-listen]')!.setAttribute('aria-pressed', String(active));
    });
    const current = items.find(t => t.id === playing);
    panel.querySelector('.take-status')!.textContent = current && pairPlaying
      ? `Playing ${pair.indexOf(current.id) + 1} of 2 · ${stamp(current)}` : '';
  }
  function stop() {
    request++;
    stopTakePlayback();
    showPlaying(null);
  }
  panel.onchange = e => {
    const select = e.target as HTMLSelectElement;
    stop();
    if (select.hasAttribute('data-song')) {
      id = select.value;
      reset();
      draw();
    } else {
      const pos = Number(select.dataset.slot);
      if (pair[1 - pos] === select.value) {
        pair[1 - pos] = pair[pos];
        panel.querySelector<HTMLSelectElement>(`[data-slot="${1 - pos}"]`)!.value = pair[pos];
      }
      pair[pos] = select.value;
    }
  };
  panel.onclick = async e => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn || btn.dataset.act) return;
    const row = btn.closest<HTMLElement>('[data-take]');
    const take = items.find(t => t.id === row?.dataset.take);
    const both = btn.hasAttribute('data-pair');
    const wasPlaying = both ? pairPlaying && !!playing : take?.id === playing;
    stop();
    const seq = request;
    const alert = panel.querySelector('.take-alert')!;
    try {
      if (both || btn.hasAttribute('data-listen')) {
        if (wasPlaying) return;
        pairPlaying = both;
        const chosen = both ? pair.map(tid => items.find(t => t.id === tid)!) : [take!];
        await playTakes(chosen, showPlaying);
      } else if (take && row) {
        if (btn.hasAttribute('data-download')) await download(take);
        else if (btn.hasAttribute('data-remove')) {
          btn.disabled = true;
          await deleteTake(take.id);
          await refreshTakeIndex();
          onChange();
          if (!panel.isConnected) return;
          if (!song && !takesFor(id).length) id = index[0]?.lickId;
          reset();
          draw();
        } else {
          const confirm = row.querySelector<HTMLElement>('.take-confirm')!;
          confirm.hidden = !btn.hasAttribute('data-delete');
          row.querySelector<HTMLElement>('.take-tools')!.hidden = !confirm.hidden;
        }
      }
    } catch {
      if (seq !== request) return;
      btn.disabled = false;
      stop();
      alert.textContent = 'Could not access this take. Check device storage and try again.';
    }
  };
  reset();
  draw();
  const background = () => { if (document.hidden) stop(); };
  document.addEventListener('visibilitychange', background);
  dialog.addEventListener('close', () => {
    stop();
    document.removeEventListener('visibilitychange', background);
  }, { once: true });
  dialog.showModal();
  dialog.scrollTop = 0;
}

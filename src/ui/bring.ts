import { detectMelody, melodyText } from '../audio/transcribe';
import { getAudioContext } from '../audio/engine';
import { exportLine, importLine, importMidi } from '../core/import';
import { keyName, parseKey } from '../core/theory';
import type { Lick } from '../core/types';

/** An import is a new piece. No audio, URL, device settings or history is copied into it. */
export function openLineEditor(dialog: HTMLDialogElement, current: Lick, onUse: (line: Lick) => void) {
  dialog.innerHTML = `
    <div class="sheet-head">
      <h2>Bring a line</h2>
      <button class="ghost" data-act="close-modal">Cancel</button>
    </div>
    <form class="line-editor">
      <div class="line-fields">
        <label>Title<input class="text-input" id="line-title" maxlength="120" placeholder="My line" /></label>
        <label>Key<input class="text-input" id="line-key" maxlength="5" required /></label>
        <label>BPM<input class="text-input" id="line-bpm" type="number" min="25" max="260" required /></label>
        <label>Meter<select class="text-input" id="line-meter"><option value="4">4/4</option><option value="3">3/4</option></select></label>
      </div>
      <label>Chords · repeat to fit<input id="line-chords" class="text-input" spellcheck="false" required /></label>
      <label>Paste tab, notes or Stringwork JSON
        <textarea class="text-input" id="line-text" wrap="off" autocapitalize="off" spellcheck="false" rows="7" maxlength="250000" placeholder="One pitch per beat, or add a duration like E4:0.5"></textarea>
      </label>
      <div class="deck-group">
        <input type="file" hidden id="line-file" accept="audio/*,.mid,.midi,.json,.txt,.tab,.m4a" />
        <button type="button" id="choose-line">Open file</button>
        <button type="button" id="copy-current">Use current tab</button>
        <button type="submit" class="primary">Save &amp; practice</button>
      </div>
      <p role="status" class="line-status"></p>
      <details><summary>How to enter a line</summary>
        <p>Use a pitch with its octave, plus for a double stop, R for a rest and | to start a new bar. A colon gives the length in beats. One chord per bar, with commas for changes inside a bar.</p>
        <p>For tab, paste six aligned lines from e| to E|. Each column takes the same fraction of the bar. Use h, p and / for slurs and slides.</p>
        <p>Use a single MIDI track, or choose a short solo recording after setting the tempo. Audio gives an editable first pass rounded to sixteenths. Check repeated notes and rests by ear.</p>
        <p>To share the current piece with an agent, save its notes, key, tempo and chords as JSON. No recording or practice history is included.</p>
        <button type="button" id="export-current">Save current piece as JSON</button>
      </details>
    </form>`;
  const get = <T extends HTMLElement = HTMLInputElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const title = get('#line-title');
  const chords = get('#line-chords');
  const tempo = get('#line-bpm');
  const source = get<HTMLTextAreaElement>('#line-text');
  const key = get('#line-key');
  const meter = get<HTMLSelectElement>('#line-meter');
  const file = get('#line-file');
  const status = get('.line-status');
  const setDetails = (l: Lick) => {
    title.value = l.title;
    key.value = keyName(l.key);
    tempo.value = String(l.tempo);
    meter.value = String(l.beats);
    chords.value = JSON.parse(exportLine(l)).chords;
    source.value = JSON.stringify({notes: l.bars.flatMap(b => b.notes)}, null, 2);
  };
  key.value = keyName(current.key);
  chords.value = key.value;
  tempo.value = String(current.tempo);
  meter.value = String(current.beats);
  status.textContent = 'Open a tab, a MIDI melody or up to one minute of solo audio. Recordings stay on this device.';
  function details() {
    const k = parseKey(key.value);
    if (!k) throw new Error('Check the key.');
    return {key:k, chords:chords.value.trim(), title:title.value, tempo:Number(tempo.value), beats: Number(meter.value) as 3|4};
  }
  function showError(e: unknown) {
    status.textContent = e instanceof Error ? e.message : 'Unable to read this file.';
    status.classList.add('invalid');
  }
  get('#copy-current').onclick = () => {
    setDetails(current);
    status.textContent = 'Adjust the notes, tempo and chords above. Saving creates a new piece.';
    status.classList.remove('invalid');
  };
  get('#export-current').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([exportLine(current)], {type:'application/json'}));
    link.download = 'stringwork-line.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  };
  source.addEventListener('paste', e => {
    const text = e.clipboardData?.getData('text/plain')?.trim();
    if (!text?.startsWith('{') || source.selectionEnd - source.selectionStart !== source.value.length) return;
    try {
      const line = importLine(text, details());
      e.preventDefault();
      setDetails(line);
      status.textContent = 'Loaded the pasted piece. Check the key, tempo and chords before saving.';
      status.classList.remove('invalid');
    } catch { /* Leave incomplete text in the editor for correction. */ }
  });
  get('#choose-line').onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    file.value = '';
    status.classList.remove('invalid');
    status.textContent = 'Reading the line…';
    const buttons = dialog.querySelectorAll('form button');
    buttons.forEach(b => b.setAttribute('disabled',''));
    try {
      if (f.size > 24 * 1024 * 1024) throw new Error('Use a shorter file, under 24 MB.');
      const meta = details();
      if (/\.(mid|midi)$/i.test(f.name)) {
        if (f.size > 1024 * 1024) throw new Error('Choose a single melody track under 1 MB.');
        setDetails(importMidi(new Uint8Array(await f.arrayBuffer()), meta));
        status.textContent = 'MIDI loaded. Check the key and chords. Playback uses the first tempo.';
      } else if (/\.(json|txt|tab)$/i.test(f.name)) {
        setDetails(importLine(await f.text(), meta));
        status.textContent = 'Check the notes and changes, then save the line.';
      } else {
        const c = getAudioContext();
        const audio = await c.decodeAudioData(await f.arrayBuffer());
        status.textContent = 'Finding notes…';
        const pitches = detectMelody(audio.getChannelData(0), audio.sampleRate, meta.tempo);
        source.value = melodyText(pitches);
        status.textContent = 'First pass · ' + pitches.length + ' notes. Check rests and repeated pitches before saving.';
      }
      if (!title.value || title.value === 'My line') title.value = f.name.replace(/\.[^.]+$/,'').slice(0,120);
    } catch(e) { showError(e); }
    finally { buttons.forEach(b => b.removeAttribute('disabled')); }
  };
  get<HTMLFormElement>('form').onsubmit = e => {
    e.preventDefault();
    try {
      const line = importLine(source.value, details());
      onUse(line);
      dialog.close();
    } catch(error) { showError(error); }
  };
  if (!dialog.open) dialog.showModal();
}

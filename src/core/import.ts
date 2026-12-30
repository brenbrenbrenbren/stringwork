import { parseMidi } from 'midi-file';
import { OPEN, keyName, parseKey, parseNote, readChords, writeChords } from './theory';
import type { Key, Lick, NoteEvent, Spot } from './types';

export interface LineDetails {
  title: string;
  tempo: number;
  key: Key;
  beats: 3 | 4;
  chords: string;
}
export interface PitchedNote { at: number; d: number; midi: number; vel?: number }

function requireValue(test: unknown, message: string): asserts test {
  if (!test) throw new Error(message);
}

function checkShape(spots: Spot[]) {
  const frets = spots.map(p => p.f).filter(f => f > 0);
  return new Set(spots.map(p => p.s)).size === spots.length &&
    (!frets.length || Math.max(...frets) - Math.min(...frets) <= 4);
}

/** Choose actual frets without changing any pitch. Account for notes still ringing. */
export function fingerNotes(input: PitchedNote[]): NoteEvent[] {
  const notes = [...input].sort((a,b) => a.at - b.at || a.midi - b.midi);
  const out: NoteEvent[] = [];
  let position = 3;
  for (let i = 0; i < notes.length;) {
    const at = notes[i].at;
    let j = i + 1;
    while (j < notes.length && notes[j].at === at) j++;
    const group = notes.slice(i, j);
    const held = out.filter(n => n.at + n.d > at + .0001).flatMap(n => n.spots);
    requireValue(held.length + group.length <= 6, 'Too many notes at once. Import just the melody track.');
    let best: Spot[] = [];
    let min = Infinity;
    function choose(spots: Spot[], cost: number) {
      if (cost >= min) return;
      if (spots.length === group.length) { best = spots; min = cost; return; }
      const midi = group[spots.length].midi;
      requireValue(Number.isInteger(midi) && midi >= 40 && midi <= 76, 'The acoustic range is E2 to E5. Move the line by an octave first.');
      for (let s = 0; s < OPEN.length; s++) {
        const f = midi - OPEN[s];
        if (f < 0 || f > 12) continue;
        const next = [...spots, {s, f}];
        if (checkShape([...held, ...next])) choose(next, cost + (f ? Math.abs(f - position) + .08 * f : 1.1));
      }
    }
    choose([], 0);
    requireValue(best.length, 'Cannot fit beat ' + (at + 1) + ' on the guitar. Shorten a held note or reduce the chord.');
    for (const [k, n] of group.entries()) {
      out.push({ at, d: n.d, spots: [best[k]], vel: n.vel });
      if (best[k].f) position = best[k].f;
    }
    i = j;
  }
  return out;
}

function makeLine(details: LineDetails, events: NoteEvent[], minBars = 1): Lick {
  const { title, tempo, beats, key } = details;
  requireValue(typeof title === 'string' && title.length <= 120, 'Use a title of up to 120 characters.');
  requireValue(Number.isFinite(tempo) && tempo >= 25 && tempo <= 260, 'Choose a tempo from 25 to 260 bpm.');
  requireValue(beats === 3 || beats === 4, 'Choose 3/4 or 4/4.');
  requireValue(typeof details.chords === 'string' && details.chords.length <= 1500, 'Enter the chord progression.');
  const parsed = readChords(details.chords, key);
  requireValue(parsed.bars.length && !parsed.bad.length && parsed.bars.every(bar => bar.length <= beats),
    'Check the chords. Put a space between bars and a comma between changes in one bar.');
  requireValue(Array.isArray(events) && events.length && events.length <= 1024, 'Use a line of 1 to 1024 note events.');
  const notes: NoteEvent[] = events.map(n => {
    requireValue(n && Number.isFinite(n.at) && n.at >= 0 && Number.isFinite(n.d) && n.d > 0, 'Check each note’s beat and duration.');
    requireValue(Array.isArray(n.spots) && n.spots.length && n.spots.length <= 6, 'Each note needs at least one string and fret.');
    const spots = n.spots.map(p => {
      requireValue(p && Number.isInteger(p.s) && p.s >= 0 && p.s <= 5 && Number.isInteger(p.f) && p.f >= 0 && p.f <= 12,
        'Use strings 0–5 and frets 0–12 for acoustic guitar.');
      return {s: p.s, f: p.f};
    });
    requireValue(!n.bend && (n.how === undefined || ['pull','hammer','slide'].includes(n.how)), 'Use slides, hammer-ons or pull-offs in acoustic mode.');
    requireValue(n.vel === undefined || (Number.isFinite(n.vel) && n.vel > 0 && n.vel <= 1), 'Set velocity between 0 and 1.');
    for (const ms of [n.offsetMs, n.releaseOffsetMs]) {
      requireValue(ms === undefined || (Number.isFinite(ms) && Math.abs(ms) <= 60), 'Use timing offsets between −60 and 60 ms.');
    }
    return { at: n.at, d: n.d, spots, how: n.how, vel: n.vel, ring: !!n.ring,
      offsetMs: n.offsetMs, releaseOffsetMs: n.releaseOffsetMs };
  }).sort((a, b) => a.at - b.at);
  const attacks = new Map<number, Spot[]>();
  for (const n of notes) {
    const spots = [...(attacks.get(n.at) ?? []), ...n.spots];
    requireValue(checkShape(spots), 'Check the simultaneous frets at beat ' + (n.at + 1) + '.');
    attacks.set(n.at, spots);
  }
  const count = Math.max(minBars, parsed.bars.length, Math.ceil(Math.max(...notes.map(n => n.at + n.d)) / beats - 1e-7));
  requireValue(count <= 64, 'Use at most 64 bars per piece.');
  const stamp = Date.now();
  return {
    id: 'line-' + stamp.toString(36), title: title.trim() || 'My line', key, tempo, beats,
    subtitle: 'Your notes in guitar tab', touchstone: 'My lines', teaches: 'Tap a note to edit it or tap a bar to loop it.',
    custom: true, createdAt: stamp, defaultVoice: 'steel',
    length: count >= 8 ? 'solo' : count >= 5 ? 'long' : 'short',
    chords: Array.from({length: count}, (_,i) => parsed.bars[i % parsed.bars.length]),
    bars: Array.from({length: count}, (_,i) => ({seed: i + 1, kept: true,
      notes: notes.filter(n => Math.floor(n.at / beats) === i)})),
    wish: { style: 'melody', busy: 2, where: 'middle', acoustic: true, room: false },
    skills: ['Phrasing'], features: ['skill:melody'],
  };
}

function readTab(text: string, details: LineDetails) {
  const labels = 'EBGDAE';
  const rows = text.split(/\r?\n/).filter(row => row.trim()).map((row,i) => {
    const match = /^\s*([eBGDAE])\s*\|(.+)/i.exec(row);
    requireValue(match && match[1].toUpperCase() === labels[i], 'Paste six aligned tab rows, high e down to low E.');
    return match[2].replace(/\|\s*$/, '').split('|');
  });
  requireValue(rows.length === 6 && rows.every(row => row.length === rows[0].length), 'Use six strings with matching bar lines.');
  const notes: NoteEvent[] = [];
  rows[0].forEach((bar, b) => {
    requireValue(bar.length && rows.every(row => row[b].length === bar.length), 'Align all six strings in bar ' + (b + 1) + '.');
    const step = details.beats / bar.length;
    rows.forEach((row,i) => {
      const cell = row[b];
      requireValue(!/[^0-9 \-hHpP/\\]/.test(cell), 'Use dashes for space, h or p for slurs and / or \\ for slides.');
      const hits = [...cell.matchAll(/\d+/g)];
      hits.forEach((hit, j) => {
        const x = hit.index!;
        const prev = cell[x-1] ?? '';
        const how = /h/i.test(prev) ? 'hammer' : /p/i.test(prev) ? 'pull' : /[/\\]/.test(prev) ? 'slide' : undefined;
        const end = hits[j + 1]?.index ?? cell.length;
        notes.push({ at: b * details.beats + x * step, d: Math.min(1, (end-x) * step), spots: [{s: 5-i, f: +hit[0]}], how });
      });
    });
  });
  return makeLine(details, notes, rows[0].length);
}

export function exportLine(lick: Lick) {
  return JSON.stringify({ title: lick.title, key: keyName(lick.key), tempo: lick.tempo, beats: lick.beats,
    chords: writeChords(lick.chords, lick.key), notes: lick.bars.flatMap(b => b.notes) }, null, 2);
}

export function importLine(source: string, details: LineDetails): Lick {
  const text = source.trim();
  requireValue(text && text.length <= 250000, 'Paste your notes or tab, or choose a file.');
  if (text.startsWith('{')) {
    const obj = JSON.parse(text);
    const key = obj.key === undefined ? details.key : parseKey(String(obj.key));
    requireValue(key, 'Check the line’s key.');
    return makeLine({title: obj.title ?? details.title, key, tempo: obj.tempo ?? details.tempo,
      beats: obj.beats ?? details.beats, chords: obj.chords ?? details.chords}, obj.notes);
  }
  if (/^[a-g]\s*\|/i.test(text)) return readTab(text, details);
  const pitches: PitchedNote[] = [];
  let at = 0;
  for (const word of text.replace(/\|/g,' | ').split(/\s+/).filter(Boolean)) {
    if (word === '|') { at = Math.ceil(at / details.beats - 1e-8) * details.beats; continue; }
    const parts = word.split(':');
    const d = parts.length === 1 ? 1 : Number(parts[1]);
    requireValue(parts.length <= 2 && d > 0 && Number.isFinite(d), 'Check the duration on ' + word.slice(0,20));
    if (!/^R$/i.test(parts[0])) for (const symbol of parts[0].split('+')) {
      const m = /^([A-Ga-g][#b♯♭]?)([2-5])$/.exec(symbol);
      requireValue(m, 'Use pitch names with octaves such as C#4 or a six-line tab.');
      const accidental = /[#♯]/.test(m[1]) ? 1 : /[b♭]$/.test(m[1].slice(1)) ? -1 : 0;
      pitches.push({ at, d, midi: (Number(m[2]) + 1) * 12 + parseNote(m[1][0])! + accidental });
    }
    at += d;
  }
  requireValue(pitches.length <= 1024, 'Use a shorter line.');
  return makeLine(details, fingerNotes(pitches), Math.ceil(at / details.beats - 1e-8));
}

export function importMidi(data: Uint8Array, details: LineDetails): Lick {
  const midi = parseMidi(data);
  const ppq = midi.header.ticksPerBeat;
  requireValue(ppq && midi.header.format !== 2, 'Choose a standard beat-based MIDI file.');
  const notes: PitchedNote[] = [];
  let tempo: number | undefined;
  let beats = details.beats;
  let parts = 0;
  for (const track of midi.tracks) {
    let ticks = 0;
    const active = new Map<number, PitchedNote>();
    const channels = new Set<number>();
    for (const ev of track) {
      ticks += ev.deltaTime;
      if (ev.type === 'timeSignature') {
        requireValue((ev.numerator === 3 || ev.numerator === 4) && ev.denominator === 4 && (!ticks || beats === ev.numerator),
          'Choose a part in a single 3/4 or 4/4 meter.');
        beats = ev.numerator;
      }
      if (ev.type === 'setTempo') tempo ??= Math.round(60_000_000 / ev.microsecondsPerBeat);
      if ((ev.type !== 'noteOn' && ev.type !== 'noteOff') || ev.channel === 9) continue;
      const id = ev.channel * 128 + ev.noteNumber;
      if (ev.type === 'noteOn' && ev.velocity) {
        requireValue(!active.has(id), 'Separate overlapping copies of the same MIDI note.');
        channels.add(ev.channel);
        active.set(id, {at: ticks / ppq, d: 0, midi: ev.noteNumber, vel: ev.velocity / 127});
      } else if (active.has(id)) {
        const n = active.get(id)!;
        n.d = ticks / ppq - n.at;
        notes.push(n);
        active.delete(id);
      }
    }
    requireValue(!active.size, 'Missing a MIDI note ending.');
    parts += channels.size;
  }
  requireValue(parts === 1 && notes.length <= 1024, 'Choose one pitched MIDI track and channel, up to 1024 notes.');
  return makeLine({...details, tempo: tempo ?? details.tempo, beats}, fingerNotes(notes));
}

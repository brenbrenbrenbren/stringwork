import { pitch } from './theory';
import type { Bar, NoteEvent, PlayMode } from './types';

// A double stop can be one tab shape or separate note-ons in an imported part.
export function hasHarmony(bars: Bar[]): boolean {
  return bars.some(({ notes }) => notes.some(n => n.spots.length > 1) ||
    new Set(notes.map(n => n.at)).size < notes.length);
}

/** Keep the highest sounding pitch at each attack, using the actual fingering
 * of this key. Never change the source line, including its bass and let-ring notes. */
export function melodyBars(bars: Bar[]): Bar[] {
  let previous: NoteEvent | undefined;
  return bars.map(bar => {
    const highest = new Map<number, NoteEvent>();
    for (const note of bar.notes) {
      for (const spot of note.spots) {
        const top = highest.get(note.at);
        if (!top || pitch(spot) > pitch(top.spots[0])) {
          highest.set(note.at, { ...note, spots: [{ ...spot }], ring: false });
        }
      }
    }
    const notes = [...highest.values()].sort((a, b) => a.at - b.at);
    for (const note of notes) {
      const from = previous?.spots[0];
      const to = note.spots[0];
      // A slur on a hidden inner voice cannot be played by the top voice.
      if (!from || from.s !== to.s || (note.how === 'hammer' && from.f >= to.f)
          || (note.how === 'pull' && from.f <= to.f) || from.f === to.f) {
        delete note.how;
      }
      if (previous) previous.d = Math.min(previous.d, note.at - previous.at);
      previous = note;
    }
    return { ...bar, notes };
  });
}

export interface PracticeRun {
  start: number; // percentage of the piece's written tempo
  ramp: boolean;
  mode: PlayMode;
  pieces: number;
  finite?: boolean; // Stop after three reps even with just one review left.
}

/** One repetition in Take Turns means hearing the example and playing the response. */
export function practicePass(run: PracticeRun, turn: number) {
  const rep = Math.floor(turn / (run.mode === 'turns' ? 2 : 1));
  const finite = run.finite || run.pieces > 1;
  const index = finite ? Math.floor(rep / 3) : 0;
  if (index >= run.pieces) return null;
  const within = finite ? rep % 3 : rep;
  const speed = run.ramp ? Math.min(100, run.start + 5 * within) : run.start;
  return { index, speed, rep: within + 1, response: run.mode === 'turns' && turn % 2 === 1 };
}

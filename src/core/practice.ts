import type { PlayMode } from './types';

export interface PracticeRun {
  start: number; // percentage of the piece's written tempo
  ramp: boolean;
  mode: PlayMode;
  pieces: number; // 1 repeats the current loop indefinitely
}

/** One repetition in Take Turns means hearing the example and playing the response. */
export function practicePass(run: PracticeRun, turn: number) {
  const rep = Math.floor(turn / (run.mode === 'turns' ? 2 : 1));
  const index = run.pieces > 1 ? Math.floor(rep / 3) : 0;
  if (index >= run.pieces) return null;
  const within = run.pieces > 1 ? rep % 3 : rep;
  const speed = run.ramp ? Math.min(100, run.start + 5 * within) : run.start;
  return { index, speed, rep: within + 1, response: run.mode === 'turns' && turn % 2 === 1 };
}

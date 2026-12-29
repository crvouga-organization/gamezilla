import type { HeadToHeadState } from './profile-head-to-head-view';

type Known = Extract<HeadToHeadState, { kind: 'ready' }>;

function played(values: Known['values']): Known {
  return { kind: 'ready', notice: null, values };
}

export const RIVALRY = played([
  { game: 'Hearts', played: 5, won: 3, lost: 2, drawn: 0 },
  { game: 'Chess', played: 9, won: 5, lost: 3, drawn: 1 },
]);

export const NEVER_PLAYED = played([]);

export const PLAYED_WITHOUT_A_SCORE = played([
  { game: 'Pong', played: 1, won: 0, lost: 0, drawn: 0 },
]);

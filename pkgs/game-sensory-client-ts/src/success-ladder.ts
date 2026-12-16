import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';

export const SUCCESS_LADDER_STEPS = 8;

const CLIMBS: ReadonlySet<GameCue> = new Set<GameCue>([
  'pair-connected',
  'word-accepted',
  'crate-home',
  'puzzle-correct',
  'combo',
]);

const SETBACKS: ReadonlySet<GameCue> = new Set<GameCue>([
  'refused',
  'puzzle-wrong',
  'word-rejected',
  'path-cut',
  'crash',
]);

const BOUNDARIES: ReadonlySet<GameCue> = new Set<GameCue>([
  'game-start',
  'match-found',
  'rematch',
  'puzzle-solved',
  'pack-completed',
  'win',
  'lose',
  'draw',
  'resign',
  'game-end',
  'time-expired',
]);

export type SuccessLadder = {
  readonly slotFor: (cue: GameCue) => number | undefined;
};

export function createSuccessLadder(): SuccessLadder {
  let next = 0;
  return {
    slotFor: (cue) => {
      if (CLIMBS.has(cue)) {
        const slot = next + 1;
        next = Math.min(next + 1, SUCCESS_LADDER_STEPS - 1);
        return slot;
      }
      if (SETBACKS.has(cue)) next = Math.max(next - 2, 0);
      if (BOUNDARIES.has(cue)) next = 0;
      return undefined;
    },
  };
}

import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';

export type SuccessLadderStep = {
  readonly slot: number;
  readonly playbackRate: number;
};

function semitoneRatio(semitones: number): number {
  return semitones === 0 ? 1 : Number((2 ** (semitones / 12)).toFixed(5));
}

export const SUCCESS_LADDER_RUNGS: readonly SuccessLadderStep[] = [
  { slot: 1, playbackRate: semitoneRatio(-7) },
  { slot: 2, playbackRate: semitoneRatio(-7) },
  { slot: 2, playbackRate: semitoneRatio(-5) },
  { slot: 1, playbackRate: 1 },
  { slot: 2, playbackRate: 1 },
  { slot: 3, playbackRate: 1 },
  { slot: 4, playbackRate: 1 },
  { slot: 5, playbackRate: 1 },
  { slot: 6, playbackRate: 1 },
  { slot: 7, playbackRate: 1 },
  { slot: 8, playbackRate: 1 },
  { slot: 7, playbackRate: semitoneRatio(5) },
  { slot: 7, playbackRate: semitoneRatio(7) },
  { slot: 8, playbackRate: semitoneRatio(7) },
  { slot: 7, playbackRate: 2 },
  { slot: 8, playbackRate: 2 },
];

export const SUCCESS_LADDER_STEPS = SUCCESS_LADDER_RUNGS.length;

const UPPER_OCTAVE_START = 11;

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
  readonly stepFor: (cue: GameCue) => SuccessLadderStep | undefined;
};

export function createSuccessLadder(): SuccessLadder {
  let next = 0;
  let last: number | null = null;
  return {
    stepFor: (cue) => {
      if (CLIMBS.has(cue)) {
        const index = next;
        last = index;
        next =
          index + 1 < SUCCESS_LADDER_STEPS ? index + 1 : UPPER_OCTAVE_START;
        return SUCCESS_LADDER_RUNGS[index];
      }
      if (SETBACKS.has(cue)) {
        next = last === null ? 0 : Math.max(last - 1, 0);
        last = next;
      }
      if (BOUNDARIES.has(cue)) {
        next = 0;
        last = null;
      }
      return undefined;
    },
  };
}

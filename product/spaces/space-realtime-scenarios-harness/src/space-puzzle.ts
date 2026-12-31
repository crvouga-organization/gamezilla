import type { WatchedContentAttempt } from '@product/game-puzzle-shared/content-trail-selection';
import { CONTENT_TRAILS } from '@product/game-puzzle-shared/content-trail-selection';
import type { GameDefinition } from '@product/spaces-shared/game';

export const SPACE_PUZZLE = 'crate-room';

export const spacePuzzle: GameDefinition = {
  id: SPACE_PUZZLE,
  sharedModules: [CONTENT_TRAILS],
  commandRouters: [],
  eventRouters: [],
  recoverEffects: () => [],
};

export const PUZZLE_PLACES = [null, 'the pack', 'the second puzzle'] as const;

export const PUZZLE_MOVES = [0, 1] as const;

export function attemptAfter(moves: number): WatchedContentAttempt {
  return {
    game: SPACE_PUZZLE,
    attemptId: 'the-attempt',
    sourceId: 'the-puzzle',
    packRevisionId: null,
    positionId: `after-${String(moves)}`,
    definition: 'crates',
    state: String(moves),
    title: 'Crates',
    difficulty: 'Easy',
    description: '',
    complete: false,
    packComplete: false,
    playtest: false,
    hintsUsed: 0,
    pack: null,
  };
}

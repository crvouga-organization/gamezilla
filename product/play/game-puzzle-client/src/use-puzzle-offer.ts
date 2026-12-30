import type { PuzzlePickState } from '@product/game-puzzle-shared/pick-state';
import {
  holdPuzzleOffer,
  type PuzzleOffer,
  resolvePuzzlePickState,
} from '@product/game-puzzle-shared/pick-state';
import { type Accessor, createMemo } from 'solid-js';
import type { useNextPuzzleId } from './use-next-puzzle-id';

export function usePuzzleOffer(args: {
  readonly request: Accessor<string>;
  readonly next: Pick<
    ReturnType<typeof useNextPuzzleId>,
    'puzzleId' | 'loading' | 'localPuzzleTotal'
  >;
  readonly online: Accessor<boolean>;
  readonly limitReached: Accessor<boolean>;
}): Accessor<PuzzlePickState> {
  const { next } = args;
  const offer = createMemo<PuzzleOffer>((previous) =>
    holdPuzzleOffer(previous, {
      request: args.request(),
      state: resolvePuzzlePickState({
        nextPuzzleId: next.puzzleId(),
        loading: next.loading(),
        localPuzzleTotal: next.localPuzzleTotal(),
        online: args.online(),
        limitReached: args.limitReached(),
      }),
    })
  );
  return () => offer().state;
}

import type { HintStage } from '@product/game-puzzle-shared/hint-stage';
import type { PuzzlePlayStatus } from '@product/game-puzzle-shared/play-attr';
import { type Accessor, createMemo } from 'solid-js';
import type { PuzzleBoardMarks } from './puzzle-feed-client';

export function usePuzzleBoardMarks(args: {
  status: Accessor<PuzzlePlayStatus | 'loading'>;
  wrongMark: Accessor<string | null>;
  hintFrom: Accessor<string | null>;
  hintTo: Accessor<string | null>;
  hintStage: Accessor<HintStage>;
  atFrontier: Accessor<boolean>;
}): Accessor<PuzzleBoardMarks> {
  return createMemo((): PuzzleBoardMarks => {
    const from = args.hintFrom();
    const to = args.hintTo();
    return {
      wrong: args.wrongMark(),
      hint: args.status() === 'solving' ? from : null,
      solution:
        args.atFrontier() &&
        args.hintStage() === 'solution' &&
        from !== null &&
        to !== null
          ? { from, to }
          : null,
    };
  });
}

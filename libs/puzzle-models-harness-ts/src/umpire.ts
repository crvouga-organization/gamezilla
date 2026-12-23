import { present } from '@pkgs/assert-root-shared-ts/present';

import type { BundledPuzzle } from '@pkgs/turn-game-shared-ts/puzzle-content';
export type Puzzle = Pick<BundledPuzzle, 'id' | 'definition' | 'witness'>;

export type PuzzleGuide = {
  readonly stray: (puzzle: Puzzle, state: string, pick: number) => string;
  readonly made?: (shape: readonly number[]) => Puzzle;
  readonly referee?: Referee;
};

export type Refused = { readonly refused: readonly string[] };

export type Ruled = {
  readonly board: string;
  readonly solved: boolean;
};

export type Umpire = {
  readonly first: Ruled;
  readonly play: (from: number, action: string) => Ruled | Refused;
};

export type Referee = {
  readonly basis: string;
  readonly open: (definition: string) => Umpire | null;
  readonly shown: (state: string) => string;
};

type ModelRules<M extends object> = {
  readonly basis: string;
  readonly open: (definition: string) => M | null;
  readonly play: (model: M, action: string) => M | Refused;
  readonly board: (model: M) => string;
  readonly solved: (model: M) => boolean;
  readonly shown: (state: string) => string;
};

export function refereeFor<M extends object>({
  basis,
  open,
  play,
  board,
  solved,
  shown,
}: ModelRules<M>): Referee {
  const ruled = (model: M): Ruled => ({
    board: board(model),
    solved: solved(model),
  });
  return {
    basis,
    shown,
    open: (definition) => {
      const first = open(definition);
      if (first === null) return null;
      const models = [first];
      return {
        first: ruled(first),
        play: (from, action) => {
          const next = play(
            present(models[from], 'the position an action starts from'),
            action
          );
          if ('refused' in next) return next;
          models.length = from + 1;
          models.push(next);
          return ruled(next);
        },
      };
    },
  };
}

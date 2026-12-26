import { lineActions } from '@product/game-puzzle-shared/step';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';

export function usePuzzleIdea(args: {
  puzzleId: Accessor<string>;
  startedAtMs: Accessor<number | null>;
  solveIdx: Accessor<number>;
  moves: Accessor<string>;
  position: Accessor<string | null>;
  open: Accessor<boolean>;
}): {
  readonly idea: Accessor<string | null>;
  readonly showIdea: () => boolean;
} {
  const { client } = usePuzzleGame();
  const [shownFor, setShownFor] = createSignal<string | null>(null);
  const move = () =>
    [args.puzzleId(), args.startedAtMs(), args.solveIdx()].join('|');
  const find = (): string | null => {
    const position = args.position();
    const action = lineActions(args.moves())[args.solveIdx()];
    return position === null || action === undefined
      ? null
      : (client.idea?.({ position, action }) ?? null);
  };
  const idea = createMemo(() =>
    args.open() && shownFor() === move() ? find() : null
  );
  return {
    idea,
    showIdea: () => {
      if (!args.open() || idea() !== null || find() === null) return false;
      setShownFor(move());
      return true;
    },
  };
}

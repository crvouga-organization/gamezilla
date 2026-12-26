import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import { type Accessor, createSignal } from 'solid-js';

export type PuzzlePackAttemptHint = {
  readonly disabled: Accessor<boolean>;
  readonly run: () => void;
};

export function usePuzzlePackAttemptHint(args: {
  readonly definition: Accessor<string>;
  readonly standing: {
    readonly progress: Accessor<
      { readonly state: string; readonly complete: boolean } | null | undefined
    >;
    readonly rulesChanged: Accessor<boolean>;
    readonly unreadable: Accessor<boolean>;
  };
  readonly play: (action: string) => void;
}): PuzzlePackAttemptHint | undefined {
  const cues = useGameCuePort();
  const game = useContentGame();
  const hint = game.content.hint;
  const state = () => args.standing.progress()?.state;
  const locked = () =>
    args.standing.unreadable() ||
    args.standing.rulesChanged() ||
    (args.standing.progress()?.complete ?? false);
  const [stuckAt, setStuckAt] = createSignal<string | null>(null);
  if (hint === undefined) return undefined;
  return {
    disabled: () => {
      const current = state();
      return locked() || current === undefined || stuckAt() === current;
    },
    run: () => {
      const current = state();
      if (current === undefined) return;
      const action = hint(args.definition(), current);
      if (action === null) {
        cues.play('refused');
        setStuckAt(current);
        return;
      }
      cues.play('puzzle-hint');
      args.play(action);
    },
  };
}

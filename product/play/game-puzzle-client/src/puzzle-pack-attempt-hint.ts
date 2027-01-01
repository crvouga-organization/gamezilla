import { createSteadySignal } from '@platform/clock-client/steady';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { Accessor } from 'solid-js';

export type PuzzlePackAttemptHint = {
  readonly unavailable: Accessor<boolean>;
  readonly disabled: Accessor<boolean>;
  readonly run: () => void;
};

export function usePuzzlePackAttemptHint(args: {
  readonly attemptId: Accessor<string>;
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
  if (hint === undefined) return undefined;
  const [unavailable, setUnavailable] = createSteadySignal(
    () => ({
      attempt: args.attemptId(),
      board: args.definition(),
      state: state(),
    }),
    (): boolean => false
  );
  const disabled = () => locked() || state() === undefined || unavailable();
  return {
    disabled,
    unavailable: () => !locked() && unavailable(),
    run: () => {
      const current = state();
      if (current === undefined || disabled()) return;
      const action = hint(args.definition(), current);
      if (action === null) {
        cues.play('refused');
        setUnavailable(true);
        return;
      }
      cues.play('puzzle-hint');
      args.play(action);
    },
  };
}

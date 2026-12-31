import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { useCreateId } from '@platform/uuid-client/solid';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import { restartPuzzleAttemptMutation } from '@product/game-puzzle-shared/restart-attempt-mutation';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, Show } from 'solid-js';

type RestartRequest = {
  readonly earlierAttemptId: string;
  readonly attemptId: string;
  readonly positionId: string;
};

function usePuzzlePackAttemptReplay(
  newRequest: () => RestartRequest,
  save: (args: RestartRequest) => Promise<void>,
  onFailure: (args: RestartRequest) => void
) {
  const game = useContentGame();
  const library = usePuzzlePacksLibraryState();
  const [replay, setReplay] = createSignal<RestartRequest | null>(null);
  const [replaySaved, setReplaySaved] = createSignal(false);
  const openableReplay = (): RestartRequest | null => {
    const args = replay();
    if (args === null || !replaySaved()) return null;
    const { attempts, positions } = library.play();
    return attempts.some((row) => row.id === args.attemptId) &&
      positions.some(
        (row) => row.id === args.positionId && row.attempt_id === args.attemptId
      )
      ? args
      : null;
  };
  createSteadyEffect(openableReplay, (args) => {
    if (args === null) return;
    setReplay(null);
    setReplaySaved(false);
    game.open({ kind: 'attempt', attemptId: args.attemptId });
  });
  return {
    replaying: () => replay() !== null,
    playAgain: async (): Promise<void> => {
      if (replay() !== null) return;
      const args = newRequest();
      setReplay(args);
      try {
        await save(args);
        setReplaySaved(true);
      } catch {
        setReplay(null);
        onFailure(args);
      }
    },
  };
}

export function usePuzzlePackAttemptRestart(attempt: Accessor<ContentAttempt>) {
  const { t } = useLingui();
  const game = useContentGame();
  const mutations = useMutationClient();
  const createId = useCreateId();
  const [request, setRequest] = createSignal<RestartRequest | null>(null);
  const [created, setCreated] = createSignal<string | null>(null);
  const newRequest = (): RestartRequest => ({
    earlierAttemptId: attempt().id,
    attemptId: createId(),
    positionId: createId(),
  });
  const save = async (args: RestartRequest): Promise<void> => {
    const result = await mutations.mutate(
      restartPuzzleAttemptMutation(game.catalog),
      args
    );
    if (!result.ok)
      throw explained(
        result.failures[0]?.message ??
          t`A new attempt could not be saved. Your earlier attempt is still here. Try again.`
      );
  };
  return {
    ask: (): void => {
      setRequest(newRequest());
    },
    asking: () => request() !== null,
    close: (): void => {
      setRequest(null);
    },
    restart: async (): Promise<void> => {
      const args = request();
      if (args === null) return;
      await save(args);
      setCreated(args.attemptId);
    },
    created,
    open: (): void => {
      const id = created();
      if (id !== null) game.open({ kind: 'attempt', attemptId: id });
    },
    ...usePuzzlePackAttemptReplay(newRequest, save, setRequest),
  };
}

export type PuzzlePackAttemptRestartTools = ReturnType<
  typeof usePuzzlePackAttemptRestart
>;

/**
 * Restart beside undo and redo. A person who closed the confirm while the
 * new attempt was still being saved finds the way into it in Restart's
 * place.
 */
export function PuzzlePackAttemptRestart(props: {
  tools: PuzzlePackAttemptRestartTools;
  disabled: boolean;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.tools.created()}
      fallback={
        <Action
          purpose="alternative"
          label={t`Restart`}
          task="restart-attempt"
          disabled={props.disabled}
          run={() => props.tools.ask()}
          dataSet={{ testid: 'content-restart' }}
        />
      }
    >
      <Action
        purpose="alternative"
        label={t`Open new attempt`}
        task="play-again"
        run={() => props.tools.open()}
        dataSet={{ testid: 'content-open-restart' }}
      />
    </Show>
  );
}

export function PuzzlePackAttemptReplay(props: {
  tools: PuzzlePackAttemptRestartTools;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="alternative"
      label={t`Play again`}
      task="restart-attempt"
      disabled={props.tools.replaying()}
      run={() => {
        void props.tools.playAgain();
      }}
      dataSet={{ testid: 'content-play-again' }}
    />
  );
}

/**
 * The confirm before a new attempt starts at the beginning. Saving closes the
 * confirm, puts that attempt on the board, and notifies in a toast so the
 * board shows what Restart promised without another modal step.
 */
export function PuzzlePackAttemptRestartConfirm(props: {
  tools: Pick<
    PuzzlePackAttemptRestartTools,
    'asking' | 'close' | 'restart' | 'open'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Change
      consequence="change"
      successOutcome="notify"
      visible={props.tools.asking()}
      onClose={() => props.tools.close()}
      title={<Trans>Restart this puzzle?</Trans>}
      message={
        <Trans>
          A new attempt starts at the beginning. Your earlier progress and
          completion stay saved.
        </Trans>
      }
      submitLabel={<Trans>Restart</Trans>}
      successTitle={t`New attempt saved`}
      errorTitle={<Trans>Couldn't restart this puzzle</Trans>}
      errorBody={
        <Trans>
          Your earlier attempt is still here. Check your connection and try
          again.
        </Trans>
      }
      operation={props.tools.restart}
      onSuccess={() => props.tools.open()}
      submitDataSet={{ testid: 'content-restart-confirm' }}
    />
  );
}

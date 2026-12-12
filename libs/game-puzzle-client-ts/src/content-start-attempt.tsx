import { chooseAttemptOpening } from '@libs/game-puzzle-shared-ts/attempt-library';
import { startPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/start-attempt-mutation';
import { DenialSurface } from '@libs/permissions-client-ts/denial-surface';
import { useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { PlayIcon } from '@pkgs/ui-root-client-ts/icons';
import {
  Action,
  type OperationLabels,
  useOperation,
} from '@pkgs/ui-root-client-ts/semantic-action';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import { useCreateId } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { useContentPackChoiceReady } from './use-content-pack-choice-ready';

function useStartLabels(): OperationLabels {
  const { t } = useLingui();
  return {
    get idle() {
      return t`Start a new attempt`;
    },
    get loading() {
      return t`Starting…`;
    },
    get error() {
      return t`Couldn't start an attempt`;
    },
  };
}

type StartAttemptProps = {
  revisionId: string;
  packRevisionId: string | null;
  disabled: boolean;
};

function useStartAttempt(
  props: StartAttemptProps,
  choiceReady: ReturnType<typeof useContentPackChoiceReady>,
  onStarted: (attemptId: string) => void
) {
  const { t } = useLingui();
  const game = useContentGame();
  const mutations = useMutationClient();
  const createId = useCreateId();
  return useOperation({
    operation: async () => {
      const attemptId = createId();
      const result = await mutations.mutate(
        startPuzzleAttemptMutation(game.catalog),
        {
          revisionId: props.revisionId,
          packRevisionId: props.packRevisionId,
          attemptId,
          positionId: createId(),
        }
      );
      if (!result.ok)
        throw new Error(
          result.failures[0]?.message ??
            t`The attempt could not be saved. Try starting again.`
        );
      onStarted(attemptId);
    },
    labels: useStartLabels(),
    get disabled() {
      return props.disabled || !choiceReady();
    },
  });
}

function useResumableAttempt(
  props: StartAttemptProps
): () => string | undefined {
  const game = useContentGame();
  const data = useContentLibraryState();
  return createMemo(() => {
    const opening = chooseAttemptOpening({
      content: data.content(),
      play: data.play(),
      game: game.content,
      revisionId: props.revisionId,
      packRevisionId: props.packRevisionId,
    });
    return opening.kind === 'resume' ? opening.attemptId : undefined;
  });
}

function ContinueAttemptButton(props: {
  attemptId: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  return (
    <Show when={props.attemptId}>
      {(id) => (
        <Action
          scope="step"
          label={t`Continue saved attempt`}
          icon={PlayIcon}
          run={() => game.open({ kind: 'attempt', attemptId: id() })}
          dataSet={{ testid: 'content-continue-attempt' }}
        />
      )}
    </Show>
  );
}

/**
 * Continue the saved attempt at a published puzzle, or start a new one;
 * whichever comes first for the person is the one filled command.
 */
export function ContentStartAttempt(props: StartAttemptProps): JSX.Element {
  const decision = useDecision(PERMISSION.puzzlesPlay);
  const choiceReady = useContentPackChoiceReady(
    () => props.revisionId,
    () => props.packRevisionId
  );
  const [created, setCreated] = createSignal<string | null>(null);
  const resumable = useResumableAttempt(props);
  const selected = () => created() ?? resumable();
  const start = useStartAttempt(props, choiceReady, setCreated);
  return (
    <Show
      when={decision().allowed}
      fallback={<DenialSurface decision={decision()} />}
    >
      <StackVertical gap="md">
        <ContinueAttemptButton attemptId={selected()} />
        <Action
          scope="step"
          purpose={selected() === undefined ? 'primary' : 'alternative'}
          operation={start}
          dataSet={{ testid: 'content-start-attempt' }}
        />
      </StackVertical>
    </Show>
  );
}

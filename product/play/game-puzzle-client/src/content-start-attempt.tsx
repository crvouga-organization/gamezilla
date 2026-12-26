import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import {
  Action,
  type OperationLabels,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useCreateId } from '@platform/uuid-client/solid';
import { chooseAttemptOpening } from '@product/game-puzzle-shared/attempt-library';
import { startPuzzleAttemptMutation } from '@product/game-puzzle-shared/start-attempt-mutation';
import { DenialSurface } from '@product/permissions-client/denial-surface';
import { useDecision } from '@product/permissions-client/use-can';
import { useRefusalWords } from '@product/permissions-client/use-refusal-words';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { usePuzzlePackChoiceReady } from './use-puzzle-pack-choice-ready';

function useStartLabels(resuming: () => boolean): OperationLabels {
  const { t } = useLingui();
  return {
    get idle() {
      return resuming() ? t`Start over` : t`Play`;
    },
    get loading() {
      return t`Starting…`;
    },
    get error() {
      return t`Couldn't start the puzzle`;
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
  choiceReady: ReturnType<typeof usePuzzlePackChoiceReady>,
  saved: () => string | undefined,
  onStarted: (attemptId: string) => void
) {
  const { t } = useLingui();
  const game = useContentGame();
  const mutations = useMutationClient();
  const createId = useCreateId();
  const refusalWords = useRefusalWords();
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
        throw explained(
          refusalWords(result.failures[0]) ??
            t`The attempt could not be saved. Try starting again.`
        );
      onStarted(attemptId);
    },
    labels: useStartLabels(() => saved() !== undefined),
    get disabled() {
      return props.disabled || !choiceReady();
    },
  });
}

function useResumableAttempt(
  props: StartAttemptProps
): () => string | undefined {
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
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
          purpose="primary"
          scope="step"
          label={t`Continue`}
          task="play"
          run={() => game.open({ kind: 'attempt', attemptId: id() })}
          dataSet={{ testid: 'content-continue-attempt' }}
        />
      )}
    </Show>
  );
}

/**
 * Continue the saved attempt at a published puzzle, or play it from the
 * start; whichever comes first for the person is the one filled command.
 * With a saved attempt the second command says what it does: start over.
 */
export function ContentStartAttempt(props: StartAttemptProps): JSX.Element {
  const decision = useDecision(PERMISSION.puzzlesPlay);
  const choiceReady = usePuzzlePackChoiceReady(
    () => props.revisionId,
    () => props.packRevisionId
  );
  const [created, setCreated] = createSignal<string | null>(null);
  const resumable = useResumableAttempt(props);
  const selected = () => created() ?? resumable();
  const start = useStartAttempt(props, choiceReady, selected, setCreated);
  return (
    <Show
      when={decision().allowed}
      fallback={<DenialSurface decision={decision()} />}
    >
      <Section purpose="workflow">
        <ContinueAttemptButton attemptId={selected()} />
        <Action
          scope="step"
          purpose={selected() === undefined ? 'primary' : 'alternative'}
          task={selected() === undefined ? 'play' : undefined}
          operation={start}
          dataSet={{ testid: 'content-start-attempt' }}
        />
      </Section>
    </Show>
  );
}

import { startPuzzlePlaytestMutation } from '@product/game-puzzle-shared/start-playtest-mutation';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';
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
import type { JSX } from '@solidjs/web';
import { contentDraftPlayable } from './content-draft-playable';

type DraftPlaytestProps = {
  documentId: string;
  writer: ReturnType<typeof useContentDraftSave>;
  /** The playtest is the draft's one next step: filled. */
  next?: boolean | undefined;
  /** A finished playtest already proves this copy: offered again. */
  again?: boolean | undefined;
  disabled: boolean;
  /** The playtest started in this builder, if any. */
  attemptId: string | null;
  onStarted: (attemptId: string) => void;
};

function usePlaytestLabels(props: DraftPlaytestProps): OperationLabels {
  const { t } = useLingui();
  return {
    get idle() {
      return props.again === true && props.next !== true
        ? t`Playtest again`
        : t`Start playtest`;
    },
    get loading() {
      return t`Preparing…`;
    },
    get error() {
      return t`Couldn't start the playtest`;
    },
  };
}

function usePlaytestStart(props: DraftPlaytestProps) {
  const { t } = useLingui();
  const game = useContentGame();
  const mutations = useMutationClient();
  const createId = useCreateId();
  return useOperation({
    operation: async () => {
      await props.writer.save();
      if (props.writer.dirty())
        throw explained(
          t`Keep the current changes before playtesting. Try saving again.`
        );
      const id = createId();
      const result = await mutations.mutate(
        startPuzzlePlaytestMutation(game.catalog),
        {
          documentId: props.documentId,
          draftId: props.writer.draftId(),
          attemptId: id,
          positionId: createId(),
        }
      );
      if (!result.ok)
        throw explained(
          result.failures[0]?.message ??
            t`Complete the required details and start the playtest again.`
        );
      props.onStarted(id);
    },
    labels: usePlaytestLabels(props),
    get disabled() {
      return (
        props.disabled ||
        !contentDraftPlayable(game.client, props.writer.body().definition)
      );
    },
  });
}

function OpenPlaytestButton(props: { attemptId: string | null }): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  return (
    <Action
      purpose="alternative"
      label={t`Open playtest`}
      disabled={props.attemptId === null}
      run={() => {
        const attemptId = props.attemptId;
        if (attemptId !== null) game.open({ kind: 'attempt', attemptId });
      }}
      dataSet={{ testid: 'content-open-playtest' }}
    />
  );
}

/**
 * Starting a private playtest of the working copy, then the way into it.
 * The builder keeps the started playtest (`attemptId`), so "Open playtest"
 * is still offered when the publish screen is opened again.
 */
export function ContentDraftPlaytest(props: DraftPlaytestProps): JSX.Element {
  const start = usePlaytestStart(props);
  return (
    <Section purpose="actions">
      <Action
        scope={props.next ? 'workflow' : 'item'}
        purpose={props.next === true ? 'primary' : 'alternative'}
        operation={start}
        dataSet={{ testid: 'content-start-playtest' }}
      />
      <OpenPlaytestButton attemptId={props.attemptId} />
    </Section>
  );
}

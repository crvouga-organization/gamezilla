import type { ContentAttempt } from '@libs/game-puzzle-shared-ts/attempt-types';
import { choosePuzzleContinuationMutation } from '@libs/game-puzzle-shared-ts/choose-attempt-position-mutation';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import { byContentId } from '@libs/puzzle-draft-client-ts/use-content-pages';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { Continuation } from '@pkgs/ui-records-client-ts/listing';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';

import { explained } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import { useCreateId } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, For, Show } from 'solid-js';

type PositionChoice = {
  readonly positionId: string;
  readonly expectedPositionId: string;
  readonly continuationId: string;
};

export function useContentPositionChoice(attempt: Accessor<ContentAttempt>) {
  const { t } = useLingui();
  const mutations = useMutationClient();
  const createId = useCreateId();
  const [choice, setChoice] = createSignal<PositionChoice | null>(null);
  const choose = async (): Promise<void> => {
    const selected = choice();
    if (selected === null) return;
    const result = await mutations.mutate(choosePuzzleContinuationMutation, {
      attemptId: attempt().id,
      ...selected,
    });
    if (!result.ok)
      throw explained(
        result.failures[0]?.message ??
          t`The continuation was not chosen. Review your kept positions and try again.`
      );
  };
  return {
    select: (positionId: string): void => {
      setChoice({
        positionId,
        expectedPositionId: attempt().current_position_id,
        continuationId: createId(),
      });
    },
    visible: () => choice() !== null,
    close: (): void => {
      setChoice(null);
    },
    choose,
  };
}

export type ContentPositionChoice = ReturnType<typeof useContentPositionChoice>;

/** The attempt's kept positions, a page at a time, the current one marked. */
export function ContentKeptPositions(props: {
  attempt: ContentAttempt;
  disabled: boolean;
  /** Asks to continue from the position `positionId`. */
  onSelect: (positionId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const data = useContentLibraryState();
  const positions = createMemo(() =>
    data
      .play()
      .positions.filter((position) => position.attempt_id === props.attempt.id)
      .toSorted(byContentId)
      .slice(0, data.pages.positions.limit())
  );
  return (
    <Show when={positions().length > 1}>
      <Collection
        scope="topic"
        title={<Trans>Saved positions</Trans>}
        note={
          <Trans>
            This puzzle was continued in more than one place, so each position
            was saved. Choose one to carry on from; the others stay saved.
          </Trans>
        }
      >
        <For keyed={false} each={positions()}>
          {(position, index) => (
            <Entry
              behavior="open"
              title={t`Saved position ${index + 1}`}
              value={
                position().id === props.attempt.current_position_id
                  ? t`On the board`
                  : undefined
              }
              disabled={
                props.disabled ||
                position().id === props.attempt.current_position_id
              }
              run={() => props.onSelect(position().id)}
              dataSet={{ testid: `content-position-${position().id}` }}
            />
          )}
        </For>
      </Collection>
      <Continuation
        page={data.pages.positions}
        loadedCount={data.pages.positions.limit()}
        label={t`Loading more saved positions`}
      />
    </Show>
  );
}

/** The confirm before the attempt continues from another kept position. */
export function ContentPositionConfirm(props: {
  choice: Pick<ContentPositionChoice, 'visible' | 'close' | 'choose'>;
}): JSX.Element {
  return (
    <Change
      consequence="change"
      visible={props.choice.visible()}
      onClose={() => props.choice.close()}
      title={<Trans>Continue from this saved position?</Trans>}
      message={<Trans>Your other saved positions stay saved.</Trans>}
      submitLabel={<Trans>Continue from here</Trans>}
      successTitle={<Trans>Position chosen</Trans>}
      errorTitle={<Trans>Couldn't switch to this position</Trans>}
      errorBody={
        <Trans>
          You're still on the position you had. Check your connection and try
          again.
        </Trans>
      }
      operation={props.choice.choose}
      submitDataSet={{ testid: 'content-position-confirm' }}
      dismissDataSet={{ testid: 'content-position-dismiss' }}
    />
  );
}

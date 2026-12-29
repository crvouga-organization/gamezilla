import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { useCreateId } from '@platform/uuid-client/solid';
import { attemptContinuations } from '@product/game-puzzle-shared/attempt-library';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import { choosePuzzleContinuationMutation } from '@product/game-puzzle-shared/choose-attempt-position-mutation';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { byContentId } from '@product/puzzle-draft-client/use-content-pages';
import { Continuation, RecordList } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';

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

/** The ends of the attempt's kept continuations, a page at a time, the current one marked. */
export function ContentKeptPositions(props: {
  attempt: ContentAttempt;
  disabled: boolean;
  /** Asks to continue from the position `positionId`. */
  onSelect: (positionId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const data = usePuzzlePacksLibraryState();
  const positions = createMemo(() =>
    attemptContinuations(data.play(), props.attempt.id)
      .toSorted(byContentId)
      .slice(0, data.pages.positions.limit())
  );
  return (
    <Show when={positions().length > 1}>
      <Collection
        scope="directory"
        title={<Trans>Saved positions</Trans>}
        note={
          <Trans>
            This puzzle was continued in more than one place, so each position
            was saved. Choose one to carry on from; the others stay saved.
          </Trans>
        }
      >
        <RecordList items={positions()} identify={(position) => position.id}>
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
        </RecordList>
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
  const { t } = useLingui();
  return (
    <Change
      consequence="change"
      successOutcome="notify"
      visible={props.choice.visible()}
      onClose={() => props.choice.close()}
      title={<Trans>Continue from this saved position?</Trans>}
      message={<Trans>Your other saved positions stay saved.</Trans>}
      submitLabel={<Trans>Continue from here</Trans>}
      successTitle={t`Position chosen`}
      errorTitle={<Trans>Couldn't switch to this position</Trans>}
      errorBody={
        <Trans>
          You're still on the position you had. Check your connection and try
          again.
        </Trans>
      }
      operation={props.choice.choose}
      submitDataSet={{ testid: 'content-position-confirm' }}
    />
  );
}

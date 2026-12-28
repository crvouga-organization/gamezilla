import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { useCreateId } from '@platform/uuid-client/solid';
import { startPuzzlePlaytestMutation } from '@product/game-puzzle-shared/start-playtest-mutation';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';
import { ContentPlaytestActions } from '@product/puzzle-workspace-client/content-playtest-actions';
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

/**
 * Starting a private playtest of the working copy, then the way into it.
 * The builder keeps the started playtest (`attemptId`), so "Open playtest"
 * is still offered when the publish screen is opened again.
 */
export function ContentDraftPlaytest(props: DraftPlaytestProps): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  const mutations = useMutationClient();
  const createId = useCreateId();
  const start = async () => {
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
  };
  return (
    <ContentPlaytestActions
      next={props.next}
      again={props.again}
      attemptId={props.attemptId}
      disabled={
        props.disabled ||
        !contentDraftPlayable(game.client, props.writer.body().definition)
      }
      onStart={start}
      onOpen={(attemptId) => game.open({ kind: 'attempt', attemptId })}
    />
  );
}

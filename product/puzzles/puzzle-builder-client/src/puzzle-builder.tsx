import { contentDraftProof } from '@product/game-puzzle-shared/content-proof';
import { ContentPreview } from '@product/puzzle-draft-client/content-preview';
import {
  useContentGame,
  useContentPlace,
} from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import {
  type BuilderInput,
  useContentAuthorWorkspace,
} from '@product/puzzle-draft-client/use-content-author-workspace';
import { useContentAuthorPublication } from '@product/puzzle-publication-client/author-publication';
import { BuilderWorkspace } from '@product/puzzle-workspace-client/builder-workspace';
import { createMemo, createSignal } from 'solid-js';
import { ContentAuthorStage } from './content-author-stage';
import {
  contentDraftPlayable,
  contentDraftPreviewable,
} from './content-draft-playable';
import { ContentDraftPlaytest } from './content-draft-playtest';

function usePuzzleProof(
  props: BuilderInput,
  writer: ReturnType<typeof useContentAuthorWorkspace>['writer']
) {
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  const definition = () => writer.body().definition;
  return createMemo(() => {
    const draft = data
      .content()
      .drafts.find((entry) => entry.id === writer.draftId());
    return contentDraftProof({
      content: data.content(),
      play: data.play(),
      game: game.content,
      draft: {
        document_id: props.document.id,
        definition: definition(),
        validation_solution:
          draft?.definition === definition() ? draft.validation_solution : null,
      },
    });
  });
}

function useScopedPlaytestAttempt(
  props: BuilderInput,
  writer: ReturnType<typeof useContentAuthorWorkspace>['writer']
) {
  const [attempt, setAttempt] = createSignal<{
    readonly documentId: string;
    readonly draftId: string;
    readonly definition: string;
    readonly attemptId: string;
  } | null>(null);
  const definition = () => writer.body().definition;
  const activeAttemptId = () => {
    const started = attempt();
    if (
      started === null ||
      started.documentId !== props.document.id ||
      started.draftId !== writer.draftId() ||
      started.definition !== definition()
    )
      return null;
    return started.attemptId;
  };
  const onStarted = (attemptId: string) =>
    setAttempt({
      documentId: props.document.id,
      draftId: writer.draftId(),
      definition: definition(),
      attemptId,
    });
  return { activeAttemptId, onStarted };
}

export function PuzzleBuilder(props: BuilderInput) {
  const workspace = useContentAuthorWorkspace(
    () => props.document,
    () => props.initial
  );
  const { writer } = workspace;
  const game = useContentGame();
  const nav = useContentPlace();
  const playtestAttempt = useScopedPlaytestAttempt(props, writer);
  const definition = () => writer.body().definition;
  const playable = createMemo(() =>
    contentDraftPlayable(game.client, definition())
  );
  const proof = usePuzzleProof(props, writer);
  const publication = useContentAuthorPublication(
    () => props.document,
    writer,
    { proof, playable }
  );
  return (
    <BuilderWorkspace
      document={props.document}
      initial={props.initial}
      onReturnToLibrary={props.onReturnToLibrary}
      workspace={workspace}
      publication={publication}
      stage={
        <ContentAuthorStage
          writer={writer}
          disabled={false}
          onChooseCopy={() => nav.open({ screen: 'copies' })}
        />
      }
      previewable={contentDraftPreviewable(game.client, definition())}
      preview={<ContentPreview definition={definition()} />}
      playtest={(next) => (
        <ContentDraftPlaytest
          documentId={props.document.id}
          writer={writer}
          next={next()}
          again={publication.tools.proven()}
          disabled={writer.saving() || workspace.conflicted()}
          attemptId={playtestAttempt.activeAttemptId()}
          onStarted={playtestAttempt.onStarted}
        />
      )}
    />
  );
}

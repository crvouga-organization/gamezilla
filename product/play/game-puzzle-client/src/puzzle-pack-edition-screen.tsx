import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import {
  type ContentText,
  useContentText,
} from '@product/moderation-client/use-content-text';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { ContentPreview } from '@product/puzzle-draft-client/content-preview';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { useDeniedView } from '@product/puzzle-draft-client/use-denied-view';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { contentEditionAvailable } from './content-availability';
import { ReportEdition } from './content-report';
import { ContentStartAttempt } from './content-start-attempt';
import { ContentEditionScreenView } from './puzzle-pack-edition-screen-view';
import { PuzzlePackOverview } from './puzzle-pack-overview';

function EditionBody(props: {
  revisionId: string;
  isPack: boolean;
  definition: string;
}): JSX.Element {
  return (
    <Show
      when={props.isPack}
      fallback={<ContentPreview definition={props.definition} />}
    >
      <PuzzlePackOverview revisionId={props.revisionId} />
    </Show>
  );
}

function editionOf(current: ContentRevision | undefined, text: ContentText) {
  return current === undefined
    ? null
    : {
        id: current.id,
        documentId: current.document_id,
        kind: current.kind,
        title: text.title(current),
        difficulty: current.difficulty,
        description: text.description(current),
      };
}

function useEditionState(props: {
  revisionId: string;
  packRevisionId: string | null;
}) {
  const data = usePuzzlePacksLibraryState();
  const revision = createMemo(() =>
    data.content().revisions.find((entry) => entry.id === props.revisionId)
  );
  const document = createMemo(() =>
    data
      .content()
      .documents.find((entry) => entry.id === revision()?.document_id)
  );
  const available = () =>
    contentEditionAvailable(
      data.content(),
      props.revisionId,
      props.packRevisionId
    );
  const edit = useDecision(PERMISSION.puzzlesEditContent, () => ({
    puzzleOwnerId: document()?.owner_id ?? '',
  }));
  const play = useDecision(PERMISSION.puzzlesPlay);
  const playDenial = useDeniedView({
    get decision() {
      return play();
    },
  });
  const text = useContentText();
  const edition = createMemo(() => editionOf(revision(), text));
  return { edition, available, edit, playDenial, revision };
}
/** `ContentEditionScreenView` wired to the library and permissions. */
export function ContentEditionScreen(props: {
  revisionId: string;
  packRevisionId: string | null;
}): JSX.Element {
  const game = useContentGame();
  const { edition, available, edit, playDenial, revision } =
    useEditionState(props);
  return (
    <ContentEditionScreenView
      edition={edition()}
      available={available()}
      canEdit={edit().allowed}
      playDenial={playDenial()}
      startAttempt={
        <ContentStartAttempt
          revisionId={props.revisionId}
          packRevisionId={props.packRevisionId}
          disabled={!available()}
        />
      }
      body={
        <>
          <EditionBody
            revisionId={props.revisionId}
            isPack={revision()?.kind === 'pack'}
            definition={revision()?.definition ?? ''}
          />
          <Show when={available() && !edit().allowed}>
            <ReportEdition revisionId={props.revisionId} />
          </Show>
        </>
      }
      onEditWorkingDraft={() => {
        const documentId = revision()?.document_id;
        if (documentId !== undefined)
          game.open({ kind: 'builder', documentId });
      }}
      onReturnToLibrary={() => game.open({ kind: 'library' })}
    />
  );
}

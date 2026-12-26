import type {
  ContentBody,
  ContentDocument,
  ContentDraft,
} from '@product/game-puzzle-shared/content-types';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { PuzzleBuilder } from '@product/puzzle-builder-client/puzzle-builder';
import { contentPlaceOf } from '@product/puzzle-draft-client/content-places';
import {
  useContentGame,
  useContentPlace,
} from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { useDeniedView } from '@product/puzzle-draft-client/use-denied-view';
import { PackBuilder } from '@product/puzzle-pack-builder-client/pack-builder';
import {
  ContentAuthorScreenView,
  type ContentAuthorScreenViewProps,
} from '@product/puzzle-workspace-client/content-author-screen-view';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, dynamicComponent, Show } from 'solid-js';

const builders = { puzzle: PuzzleBuilder, pack: PackBuilder };

const NO_BODY: ContentBody = {
  title: '',
  description: '',
  difficulty: '',
  definition: '',
};
const NO_SAVE = { saving: false, dirty: false, error: null } as const;

function AuthorUnavailable(props: {
  documentId: string;
  status: ContentAuthorScreenViewProps['status'];
  denial: ContentAuthorScreenViewProps['denial'];
  kind: ContentAuthorScreenViewProps['kind'];
  onReturnToLibrary: () => void;
}): JSX.Element {
  const game = useContentGame();
  const nav = useContentPlace();
  return (
    <ContentAuthorScreenView
      status={props.status}
      denial={props.denial}
      documentId={props.documentId}
      kind={props.kind}
      body={NO_BODY}
      save={NO_SAVE}
      conflicted={false}
      metadataDisabled
      disabled
      place={contentPlaceOf('builder', nav.place())}
      onOpen={nav.open}
      standing={{ kind: 'validate', invalid: false }}
      onChangeBody={() => undefined}
      onSaveAgain={() => undefined}
      onReturnToLibrary={props.onReturnToLibrary}
      onLeave={game.back}
    />
  );
}

function useAuthorDenial(
  data: ReturnType<typeof usePuzzlePacksLibraryState>,
  document: Accessor<ContentDocument | undefined>
) {
  const decision = useDecision(PERMISSION.puzzlesEditContent, () => ({
    puzzleOwnerId: document()?.owner_id ?? '',
  }));
  return useDeniedView({
    get decision() {
      return data.isLoading() || document() === undefined ? null : decision();
    },
  });
}

function authorStatus(
  data: ReturnType<typeof usePuzzlePacksLibraryState>,
  document: ContentDocument | undefined,
  initial: ContentDraft | null
): ContentAuthorScreenViewProps['status'] {
  if (data.isLoading()) return 'loading';
  if (document === undefined) return data.isFetching() ? 'loading' : 'gone';
  if (initial !== null) return 'ready';
  return data.isFetching() ? 'loading' : 'missing';
}

/** `ContentAuthorScreenView` wired to the library, permissions and saves. */
export function ContentAuthorScreen(props: {
  documentId: string;
}): JSX.Element {
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  const document = createMemo(() =>
    data
      .content()
      .documents.find(
        (entry) => entry.id === props.documentId && entry.deleted_at === null
      )
  );
  const initial = createMemo<ContentDraft | null>(
    (first) =>
      first ??
      data
        .content()
        .drafts.find((entry) => entry.id === document()?.working_draft_id) ??
      null
  );
  const denial = useAuthorDenial(data, document);
  const status = () => authorStatus(data, document(), initial());
  const workspaceInput = createMemo(() => {
    const doc = document();
    const first = initial();
    if (status() !== 'ready' || denial() !== undefined) return null;
    return doc === undefined || first === null
      ? null
      : { document: doc, initial: first };
  });
  const Builder = dynamicComponent(
    () => builders[document()?.kind ?? 'puzzle']
  );
  const onReturnToLibrary = (): void => game.open({ kind: 'library' });
  return (
    <Show
      when={workspaceInput()}
      fallback={
        <AuthorUnavailable
          documentId={props.documentId}
          status={status()}
          denial={denial()}
          kind={document()?.kind ?? 'puzzle'}
          onReturnToLibrary={onReturnToLibrary}
        />
      }
    >
      {(input) => (
        <Builder
          document={input().document}
          initial={input().initial}
          onReturnToLibrary={onReturnToLibrary}
        />
      )}
    </Show>
  );
}

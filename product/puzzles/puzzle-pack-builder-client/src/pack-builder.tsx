import { useLingui } from '@platform/lingui-solid-client/macro';
import { decodePackDefinition } from '@product/game-puzzle-shared/puzzle-pack';
import {
  type PuzzlePacksLibrary,
  workingContentDraft,
} from '@product/game-puzzle-shared/puzzle-packs-library';
import {
  type ContentText,
  useContentText,
} from '@product/moderation-client/use-content-text';
import { contentPlaceOf } from '@product/puzzle-draft-client/content-places';
import { useContentPlace } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import {
  type BuilderInput,
  useContentAuthorWorkspace,
} from '@product/puzzle-draft-client/use-content-author-workspace';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';
import { useContentAuthorPublication } from '@product/puzzle-publication-client/author-publication';
import type { PackGap } from '@product/puzzle-publication-client/content-publication-steps';
import { BuilderWorkspace } from '@product/puzzle-workspace-client/builder-workspace';
import { createEffect, createMemo, createSignal, untrack } from 'solid-js';
import { PuzzlePackEditor } from './puzzle-pack-editor';
import { PuzzlePackRemoval } from './puzzle-pack-items';
import { PuzzlePackPreview } from './puzzle-pack-preview';
import { usePuzzlePackEdit } from './use-content-pack-edit';

function useAdoption(
  data: ReturnType<typeof usePuzzlePacksLibraryState>,
  writer: ReturnType<typeof useContentDraftSave>
) {
  const [adopting, setAdopting] = createSignal<string | null>(null);
  createEffect(
    () => data.content().drafts.find((entry) => entry.id === adopting()),
    (draft) => {
      if (draft === undefined) return;
      untrack(() => writer.adopt(draft));
      setAdopting(null);
    }
  );
  return { adopting, setAdopting };
}

function waitingDrafts(
  definition: string,
  library: PuzzlePacksLibrary,
  untitled: string,
  text: ContentText
): readonly { id: string; title: string }[] {
  const pack = decodePackDefinition(definition);
  return (pack?.items ?? []).flatMap((item) => {
    const doc = library.documents.find(
      (entry) => entry.id === item.puzzleId && entry.deleted_at === null
    );
    if (doc === undefined || doc.status === 'published') return [];
    const title = text
      .title(workingContentDraft(library, doc.id) ?? undefined)
      .trim();
    return [{ id: doc.id, title: title === '' ? untitled : title }];
  });
}

function packGapOf(definition: string): PackGap | null {
  const pack = decodePackDefinition(definition);
  if (pack === null) return 'unreadable';
  return pack.items.length === 0 ? 'empty' : null;
}

function PackPreview(props: { definition: string }) {
  const nav = useContentPlace();
  const selected = () => {
    const place = contentPlaceOf('builder', nav.place());
    return place.screen === 'preview' ? place.puzzleId : null;
  };
  const preview = (puzzleId: string | null) =>
    nav.open({ screen: 'preview', puzzleId });
  return (
    <PuzzlePackPreview
      definition={props.definition}
      puzzleId={selected()}
      onSelect={preview}
      onAddPuzzles={() => nav.open({ screen: 'board' })}
      onBack={() => preview(null)}
    />
  );
}

function usePackStanding(
  props: BuilderInput,
  writer: ReturnType<typeof useContentDraftSave>
) {
  const { t } = useLingui();
  const data = usePuzzlePacksLibraryState();
  const text = useContentText();
  const nav = useContentPlace();
  const definition = () => writer.body().definition;
  const waiting = createMemo(() =>
    waitingDrafts(definition(), data.content(), t`Untitled draft`, text)
  );
  const packGap = createMemo(() => packGapOf(definition()));
  const otherCopies = createMemo(() =>
    data
      .content()
      .drafts.some(
        (draft) =>
          draft.document_id === props.document.id &&
          draft.id !== writer.draftId()
      )
  );
  const openCopies = () =>
    otherCopies() ? () => nav.open({ screen: 'copies' }) : undefined;
  return { waiting, packGap, openCopies };
}

export function PackBuilder(props: BuilderInput) {
  const workspace = useContentAuthorWorkspace(
    () => props.document,
    () => props.initial
  );
  const { writer, history } = workspace;
  const data = usePuzzlePacksLibraryState();
  const { adopting, setAdopting } = useAdoption(data, writer);
  const tools = usePuzzlePackEdit({
    get documentId() {
      return props.document.id;
    },
    writer,
    onSaved: (id) => {
      history.record(writer.draftId(), id);
      setAdopting(id);
    },
  });
  const [removing, setRemoving] = createSignal<string | null>(null);
  const locked = () =>
    adopting() !== null ||
    tools.change.loading() ||
    tools.create.phase() === 'loading';
  const definition = () => writer.body().definition;
  const { waiting, packGap, openCopies } = usePackStanding(props, writer);
  const document = () => props.document;
  const publication = useContentAuthorPublication(document, writer, {
    waiting,
    packGap,
  });
  return (
    <BuilderWorkspace
      document={props.document}
      initial={props.initial}
      onReturnToLibrary={props.onReturnToLibrary}
      workspace={workspace}
      publication={publication}
      editingLocked={locked()}
      previewable={packGap() !== 'unreadable'}
      stage={
        <PuzzlePackEditor
          writer={writer}
          disabled={writer.saving() || locked() || workspace.conflicted()}
          tools={tools}
          onRemove={setRemoving}
          onChooseCopy={openCopies()}
          onReturnToLibrary={props.onReturnToLibrary}
        />
      }
      preview={<PackPreview definition={definition()} />}
      confirms={
        <PuzzlePackRemoval
          puzzleId={removing()}
          tools={tools}
          onClose={() => setRemoving(null)}
        />
      }
    />
  );
}

import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { decodePackDefinition } from '@product/game-puzzle-shared/puzzle-pack';
import { useContentText } from '@product/moderation-client/use-content-text';
import { contentPlaceOf } from '@product/puzzle-draft-client/content-places';
import { useContentPlace } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import {
  type BuilderInput,
  useContentAuthorWorkspace,
} from '@product/puzzle-draft-client/use-content-author-workspace';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';
import { useContentAuthorPublication } from '@product/puzzle-publication-client/author-publication';
import { BuilderWorkspace } from '@product/puzzle-workspace-client/builder-workspace';
import { createMemo, createSignal, untrack } from 'solid-js';
import { type PackPuzzle, packContents } from './pack-contents';
import { PuzzlePackEditor } from './puzzle-pack-editor';
import { PuzzlePackRemoval } from './puzzle-pack-items';
import { PuzzlePackPreview } from './puzzle-pack-preview';
import { usePuzzlePackEdit } from './use-content-pack-edit';

function useAdoption(
  data: ReturnType<typeof usePuzzlePacksLibraryState>,
  writer: ReturnType<typeof useContentDraftSave>
) {
  const [adopting, setAdopting] = createSignal<string | null>(null);
  createSteadyEffect(
    () => data.content().drafts.find((entry) => entry.id === adopting()),
    (draft) => {
      if (draft === undefined) return;
      untrack(() => writer.adopt(draft));
      setAdopting(null);
    }
  );
  return { adopting, setAdopting };
}

function PackPreview(props: { puzzles: readonly PackPuzzle[] }) {
  const nav = useContentPlace();
  const selected = () => {
    const place = contentPlaceOf('builder', nav.place());
    return place.screen === 'preview' ? place.puzzleId : null;
  };
  const preview = (puzzleId: string | null) =>
    nav.open({ screen: 'preview', puzzleId });
  return (
    <PuzzlePackPreview
      puzzles={props.puzzles}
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
  const definition = createMemo(() =>
    decodePackDefinition(writer.body().definition)
  );
  const contents = createMemo(() => packContents(definition(), data.content()));
  const waiting = createMemo(() =>
    contents()
      .puzzles.filter((item) => item.document?.status === 'draft')
      .map(({ id, source }) => ({
        id,
        title: text.title(source).trim() || t`Untitled draft`,
      }))
  );
  const packGap = () => contents().gap;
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
  const titleOf = (id: string | null) =>
    text.title(contents().puzzles.find((puzzle) => puzzle.id === id)?.source);
  return { contents, waiting, packGap, openCopies, titleOf };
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
  const pack = usePackStanding(props, writer);
  const document = () => props.document;
  const publication = useContentAuthorPublication(document, writer, pack);
  return (
    <BuilderWorkspace
      document={props.document}
      initial={props.initial}
      onReturnToLibrary={props.onReturnToLibrary}
      workspace={workspace}
      publication={publication}
      editingLocked={locked()}
      previewable={pack.packGap() !== 'unreadable'}
      stage={
        <PuzzlePackEditor
          contents={pack.contents()}
          disabled={writer.saving() || locked() || workspace.conflicted()}
          tools={tools}
          onRemove={setRemoving}
          onChooseCopy={pack.openCopies()}
          onReturnToLibrary={props.onReturnToLibrary}
        />
      }
      preview={<PackPreview puzzles={pack.contents().puzzles} />}
      confirms={
        <PuzzlePackRemoval
          puzzleId={removing()}
          title={pack.titleOf(removing())}
          tools={tools}
          onClose={() => setRemoving(null)}
        />
      }
    />
  );
}

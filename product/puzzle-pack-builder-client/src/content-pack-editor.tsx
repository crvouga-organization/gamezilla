import { isBundledContent } from '@product/game-puzzle-shared/bundled-content';
import { discoverContent } from '@product/game-puzzle-shared/content-library';
import { decodePackDefinition } from '@product/game-puzzle-shared/content-pack';
import { useContentText } from '@product/moderation-client/use-content-text';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { useContentLibraryState } from '@product/puzzle-draft-client/library-context';
import type { PuzzleContentClient } from '@product/puzzle-draft-client/puzzle-content-client';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Continuation } from '@platform/ui-records-client/listing';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import { ContentPackEditorView } from './content-pack-editor-view';
import { ContentPackItems } from './content-pack-items';
import type { useContentPackEdit } from './use-content-pack-edit';

type PackEditorProps = {
  writer: ReturnType<typeof useContentDraftSave>;
  disabled: boolean;
  tools: ReturnType<typeof useContentPackEdit>;
  onChooseCopy: (() => void) | undefined;
  onReturnToLibrary: () => void;
  /** Asks to take a puzzle out; the builder's shell confirms first. */
  onRemove: (puzzleId: string) => void;
};

function previewRenderer(
  client: PuzzleContentClient
): ((definition: string) => JSX.Element) | undefined {
  const Preview = client.Preview;
  return Preview === undefined
    ? undefined
    : (definition: string) => <Preview definition={definition} />;
}

function usePackContents(writer: PackEditorProps['writer']) {
  const game = useContentGame();
  const data = useContentLibraryState();
  const pack = createMemo(() => decodePackDefinition(writer.body().definition));
  const available = createMemo(() =>
    discoverContent(data.content(), game.id).filter(
      (entry) =>
        entry.kind === 'puzzle' &&
        !isBundledContent(entry.document_id) &&
        !pack()?.items.some((item) => item.puzzleId === entry.document_id)
    )
  );
  const ids = createMemo(
    () => pack()?.items.map((item) => item.puzzleId) ?? []
  );
  return { readable: () => pack() !== null, available, ids };
}

export function ContentPackEditor(props: PackEditorProps): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  const data = useContentLibraryState();
  const text = useContentText();
  const tools = untrack(() => props.tools);
  const { readable, available, ids } = usePackContents(
    untrack(() => props.writer)
  );
  const busy = (): boolean => props.disabled || tools.change.loading();
  return (
    <ContentPackEditorView
      readable={readable()}
      onChooseCopy={props.onChooseCopy}
      onReturnToLibrary={props.onReturnToLibrary}
      count={ids().length}
      order={
        <ContentPackItems
          ids={ids()}
          tools={tools}
          disabled={props.disabled}
          onRemove={(id) => props.onRemove(id)}
        />
      }
      candidates={available().map((entry) => ({
        id: entry.id,
        title: text.title(entry),
        caption: entry.difficulty,
        preview: entry.definition,
      }))}
      renderPreview={previewRenderer(game.client)}
      addDisabled={busy()}
      onAdd={(id) => {
        const puzzleId = available().find(
          (revision) => revision.id === id
        )?.document_id;
        if (puzzleId !== undefined) tools.execute({ kind: 'add', puzzleId });
      }}
      loadMore={
        <Continuation
          page={data.pages.published}
          loadedCount={data.pages.published.documents().length}
          label={t`Load more published puzzles`}
        />
      }
      create={
        <CreateInPack
          tools={tools}
          disabled={busy()}
          first={ids().length === 0}
        />
      }
    />
  );
}

function CreateInPack(props: {
  tools: ReturnType<typeof useContentPackEdit>;
  disabled: boolean;
  first: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  return (
    <Show when={game.client.authoring !== undefined}>
      <Section purpose="actions">
        <Action
          scope="step"
          purpose={props.first ? 'primary' : 'alternative'}
          operation={props.tools.create}
          task="create"
          dataSet={{ testid: 'content-create-in-pack' }}
          disabled={props.disabled}
        />
        <Show when={props.tools.created()}>
          {(id) => (
            <Action
              scope="step"
              purpose="alternative"
              label={t`Open the new puzzle draft`}
              dataSet={{ testid: 'content-open-pack-puzzle' }}
              run={() => game.open({ kind: 'builder', documentId: id() })}
            />
          )}
        </Show>
      </Section>
    </Show>
  );
}

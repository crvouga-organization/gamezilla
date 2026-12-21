import { isBundledContent } from '@libs/game-puzzle-shared-ts/bundled-content';
import { discoverContent } from '@libs/game-puzzle-shared-ts/content-library';
import { decodePackDefinition } from '@libs/game-puzzle-shared-ts/content-pack';
import { useContentText } from '@libs/moderation-client-ts/use-content-text';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import type { PuzzleContentClient } from '@libs/puzzle-draft-client-ts/puzzle-content-client';
import type { useContentDraftSave } from '@libs/puzzle-draft-client-ts/use-content-draft-save';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Continuation } from '@pkgs/ui-records-client-ts/listing';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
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

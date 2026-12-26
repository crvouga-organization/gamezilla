import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Heading,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { decodePackDefinition } from '@product/game-puzzle-shared/puzzle-pack';
import { workingContentDraft } from '@product/game-puzzle-shared/puzzle-packs-library';
import { useContentText } from '@product/moderation-client/use-content-text';
import { ContentPreview } from '@product/puzzle-draft-client/content-preview';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { ContentStatusChip } from '@product/puzzle-publication-client/content-chips';

import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

export type PuzzlePackPreviewItem = {
  readonly id: string;
  readonly title: string;
  readonly published: boolean;
  readonly available: boolean;
};

export type PuzzlePackPreviewed = {
  readonly title: string;
  readonly position: number;
  readonly board: JSX.Element;
};

function EmptyPackPreview(props: { onAddPuzzles: () => void }): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="page"
      subject="puzzle"
      title={t`This pack has no puzzles yet`}
      body={t`Add a published puzzle or create a new one to see it as a solver will.`}
      action={{
        label: t`Add a puzzle`,
        onClick: () => props.onAddPuzzles(),
      }}
    />
  );
}

function PackPreviewList(props: {
  items: readonly PuzzlePackPreviewItem[];
  onSelect: (puzzleId: string) => void;
  onAddPuzzles: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.items.length > 0}
      fallback={<EmptyPackPreview onAddPuzzles={props.onAddPuzzles} />}
    >
      <Collection
        scope="topic"
        title={<Trans>Pack preview</Trans>}
        note={
          <Trans>
            People can choose any puzzle. Only published editions can be
            included when you publish this pack.
          </Trans>
        }
      >
        <For each={props.items}>
          {(item, index) => (
            <Entry
              behavior="open"
              dataSet={{ testid: `content-preview-puzzle-${item.id}` }}
              identity={
                <Phrase purpose="sequence">{String(index() + 1)}</Phrase>
              }
              title={
                item.title ||
                (item.available ? t`Untitled draft` : t`Unavailable puzzle`)
              }
              description={
                item.published || !item.available
                  ? undefined
                  : t`Draft, not yet in a published pack`
              }
              value={
                <ContentStatusChip
                  status={item.published ? 'published' : 'draft'}
                />
              }
              whenAvailable={
                item.available ? () => props.onSelect(item.id) : undefined
              }
            />
          )}
        </For>
      </Collection>
    </Show>
  );
}

/**
 * A pack draft as a solver meets it, presentational: its puzzles in order,
 * each opening its own preview; a previewed puzzle is named with its place
 * in the pack (`Puzzle 2 of 3`) over its board.
 */
export function PuzzlePackPreviewView(props: {
  items: readonly PuzzlePackPreviewItem[];
  previewed: PuzzlePackPreviewed | null;
  onSelect: (puzzleId: string) => void;
  onAddPuzzles: () => void;
  /** Returns from a previewed puzzle to the pack's list. */
  onBack: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="chapter" dataSet={{ testid: 'content-pack-preview' }}>
      <Show
        when={props.previewed}
        fallback={
          <PackPreviewList
            items={props.items}
            onSelect={props.onSelect}
            onAddPuzzles={props.onAddPuzzles}
          />
        }
      >
        {(puzzle) => (
          <>
            <Section purpose="sequence">
              <Narrative purpose="metadata">
                {t`Puzzle ${puzzle().position} of ${props.items.length}`}
              </Narrative>
              <Heading
                purpose="selection"
                testId="content-preview-puzzle-title"
              >
                {puzzle().title || t`Untitled draft`}
              </Heading>
            </Section>
            {puzzle().board}
            <Action
              scope="step"
              purpose="alternative"
              label={t`Back to the pack`}
              task="return"
              run={() => props.onBack()}
              dataSet={{ testid: 'content-preview-back' }}
            />
          </>
        )}
      </Show>
    </Section>
  );
}

/**
 * A pack draft as a solver meets it: its puzzles in order, each opening
 * its own preview (`puzzleId`); Back returns to the list.
 */
export function PuzzlePackPreview(props: {
  definition: string;
  /** The puzzle previewed; `null` shows the pack's list. */
  puzzleId: string | null;
  onSelect: (puzzleId: string) => void;
  onAddPuzzles: () => void;
  /** Returns to the pack's list. */
  onBack: () => void;
}): JSX.Element {
  const data = usePuzzlePacksLibraryState();
  const text = useContentText();
  const pack = createMemo(() => decodePackDefinition(props.definition));
  const entry = (id: string) => {
    const item = pack()?.items.find((value) => value.puzzleId === id);
    if (item === undefined) return null;
    const doc = data.content().documents.find((value) => value.id === id);
    const revision = data
      .content()
      .revisions.find(
        (value) => value.id === (item.revisionId ?? doc?.published_revision_id)
      );
    return revision ?? workingContentDraft(data.content(), id);
  };
  const items = createMemo((): PuzzlePackPreviewItem[] =>
    (pack()?.items ?? []).map((item) => ({
      id: item.puzzleId,
      title: text.title(entry(item.puzzleId) ?? undefined),
      available: entry(item.puzzleId) != null,
      published:
        data.content().documents.find((doc) => doc.id === item.puzzleId)
          ?.status === 'published',
    }))
  );
  const previewed = createMemo((): PuzzlePackPreviewed | null => {
    const id = props.puzzleId;
    const puzzle = id === null ? undefined : entry(id);
    if (id === null || puzzle === undefined || puzzle === null) return null;
    return {
      title: text.title(puzzle),
      position: items().findIndex((item) => item.id === id) + 1,
      board: <ContentPreview definition={puzzle.definition} />,
    };
  });
  return (
    <PuzzlePackPreviewView
      items={items()}
      previewed={previewed()}
      onSelect={props.onSelect}
      onAddPuzzles={props.onAddPuzzles}
      onBack={props.onBack}
    />
  );
}

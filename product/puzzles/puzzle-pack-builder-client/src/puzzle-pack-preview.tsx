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
import type { ContentDocument } from '@product/game-puzzle-shared/content-types';
import { useContentText } from '@product/moderation-client/use-content-text';
import { ContentPreview } from '@product/puzzle-draft-client/content-preview';
import { ContentStatusChip } from '@product/puzzle-publication-client/content-chips';

import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import type { PackPuzzle } from './pack-contents';

export type PuzzlePackPreviewItem = {
  readonly id: string;
  readonly title: string;
  readonly status: ContentDocument['status'] | undefined;
  readonly earlier?: boolean;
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
  const description = (item: PuzzlePackPreviewItem) => {
    if (item.status === 'withdrawn')
      return t`This puzzle must be published again or removed from the pack.`;
    if (!item.available) return t`This copy is unavailable on this device.`;
    if (item.earlier) return t`This pack keeps an earlier edition.`;
    return item.status === 'draft'
      ? t`Publish this puzzle before publishing the pack.`
      : undefined;
  };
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
              description={description(item)}
              value={
                <Show when={item.status}>
                  {(status) => <ContentStatusChip status={status()} />}
                </Show>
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
  puzzles: readonly PackPuzzle[];
  /** The puzzle previewed; `null` shows the pack's list. */
  puzzleId: string | null;
  onSelect: (puzzleId: string) => void;
  onAddPuzzles: () => void;
  /** Returns to the pack's list. */
  onBack: () => void;
}): JSX.Element {
  const text = useContentText();
  const items = createMemo((): PuzzlePackPreviewItem[] =>
    props.puzzles.map(({ id, source, document, earlier }) => ({
      id,
      title: text.title(source).trim(),
      available: source !== undefined,
      status: document?.status,
      earlier,
    }))
  );
  const previewed = createMemo((): PuzzlePackPreviewed | null => {
    if (props.puzzleId === null) return null;
    const index = props.puzzles.findIndex((item) => item.id === props.puzzleId);
    const puzzle = props.puzzles[index]?.source;
    if (!puzzle) return null;
    return {
      title: text.title(puzzle).trim(),
      position: index + 1,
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

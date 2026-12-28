import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { StoryCountingPreview } from '@product/puzzle-workspace-client/content-story.example';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { PuzzlePackItemRow } from './puzzle-pack-editor-view';

export type StoryPackPuzzle = {
  readonly id: string;
  readonly title: string;
  readonly caption: string;
  readonly status: 'published' | 'draft' | undefined;
  readonly open?: 'edit' | 'view' | null;
};

export const PACK_PUZZLES: readonly StoryPackPuzzle[] = [
  {
    id: 'puzzle-count-to-five',
    title: 'Count to five',
    caption: '',
    status: 'published',
  },
  {
    id: 'puzzle-count-to-seven',
    title: 'Count to seven',
    caption: '',
    status: 'published',
  },
  {
    id: 'puzzle-count-to-nine',
    title: 'Count to nine',
    caption: 'Open it to publish it first',
    status: 'draft',
  },
];

export const PACK_STORY_COUNT = PACK_PUZZLES.length;

export function packStoryWaitingOn(
  puzzles: readonly StoryPackPuzzle[]
): readonly string[] {
  return puzzles
    .filter((puzzle) => puzzle.status === 'draft')
    .map((puzzle) => puzzle.title);
}

export const PACK_STORY_CANDIDATES = [
  {
    id: 'revision-thirteen',
    title: 'Thirteen without overshooting',
    caption: 'Medium',
    preview: 'target:13',
  },
] as const;

export function renderCountingPreview(definition: string): JSX.Element {
  return <StoryCountingPreview definition={definition} />;
}

export function StoryPackOrder(props: {
  disabled?: boolean;
  puzzles?: readonly StoryPackPuzzle[];
}): JSX.Element {
  const puzzles = () => props.puzzles ?? PACK_PUZZLES;
  return (
    <For each={puzzles()}>
      {(puzzle, index) => (
        <PuzzlePackItemRow
          id={puzzle.id}
          position={index() + 1}
          title={puzzle.title}
          caption={puzzle.caption}
          status={puzzle.status}
          first={index() === 0}
          last={index() === puzzles().length - 1}
          disabled={props.disabled === true}
          open={puzzle.open === undefined ? 'edit' : puzzle.open}
          onOpen={() => undefined}
          onUp={() => undefined}
          onDown={() => undefined}
          onRemove={() => undefined}
        />
      )}
    </For>
  );
}

export function StoryPackCreate(props: {
  disabled?: boolean;
  first?: boolean;
}): JSX.Element {
  return (
    <Section purpose="unit">
      <Action
        scope="step"
        purpose={props.first === true ? 'primary' : 'alternative'}
        task="create"
        run={() => undefined}
        label="Create puzzle in this pack"
        disabled={props.disabled}
      />
    </Section>
  );
}

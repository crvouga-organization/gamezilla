import { platformEditions } from '@libs/game-puzzle-shared-ts/bundled-content';
import type { ContentLibrary } from '@libs/game-puzzle-shared-ts/content-library';
import type {
  ContentDocument,
  ContentDraft,
  ContentKind,
  ContentRevision,
} from '@libs/game-puzzle-shared-ts/content-types';
import {
  markWritten,
  storedText,
} from '@libs/moderation-shared-ts/user-written';
import type {
  PuzzleContentClient,
  PuzzleEditorProps,
  PuzzlePlayerProps,
} from '@libs/puzzle-draft-client-ts/puzzle-content-client';
import { StoryCountingPreview } from '@libs/puzzle-workspace-client-ts/content-story.example';
import { CountingTrack } from '@pkgs/game-board-ui-client-ts/diagrams';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { STORY_ME } from './content-story-engine.example';

export const COUNTING = 'counting';

const targetOf = (definition: string): number =>
  Number(/^target:(\d+)$/.exec(definition)?.[1] ?? 0);

const NO_TARGET = {
  accepted: false,
  issues: [{ code: 'TARGET_REQUIRED', message: 'Choose a target first.' }],
} as const;

export const COUNTING_CONTENT: PuzzleContent = {
  rulesVersion: 1,
  history: 'snapshots',
  rules: {
    validateDefinition: (definition) =>
      targetOf(definition) > 0
        ? { valid: true }
        : { valid: false, issues: NO_TARGET.issues },
    initial: (definition) =>
      targetOf(definition) > 0 ? { accepted: true, state: '0' } : NO_TARGET,
    validateState: () => ({ valid: true }),
    apply: (definition, state, action) => {
      const next = Number(state) + Number(action);
      return next > targetOf(definition)
        ? NO_TARGET
        : { accepted: true, state: String(next) };
    },
    complete: (definition, state) => Number(state) === targetOf(definition),
  },
  hint: (definition, state) =>
    Number(state) < targetOf(definition) ? '1' : null,
  statistics: (definition, state) => ({
    remaining: targetOf(definition) - Number(state),
  }),
};

function CountingPlayer(props: PuzzlePlayerProps): JSX.Element {
  const step = (size: number, label: string) => (
    <Action
      purpose="alternative"
      label={label}
      disabled={
        props.disabled ||
        Number(props.state) + size > targetOf(props.definition)
      }
      run={() => props.onAction(String(size))}
    />
  );
  return (
    <Section purpose="form">
      <CountingTrack
        target={targetOf(props.definition)}
        current={Number(props.state)}
        testId="story-counting-player"
      />
      {step(1, 'Take one step')}
      {step(2, 'Take two steps')}
    </Section>
  );
}

function CountingEditor(props: PuzzleEditorProps): JSX.Element {
  return (
    <Section purpose="form">
      <StoryCountingPreview definition={props.definition} />
      <Field
        meaning="number"
        label="Target"
        value={props.definition.slice('target:'.length)}
        limit={2}
        disabled={props.disabled}
        onEdit={(value) => props.onChange(`target:${value}`)}
      />
    </Section>
  );
}

export const COUNTING_CLIENT: PuzzleContentClient = {
  cues: () => [],
  Player: CountingPlayer,
  Preview: StoryCountingPreview,
  frame: { stats: { remaining: () => 'Steps left' }, turnStatus: () => null },
  authoring: {
    initialDefinition: () => 'target:',
    Editor: CountingEditor,
    readable: (definition) => targetOf(definition) > 0,
  },
};

const shipped = (id: string, title: string, targets: readonly number[]) => ({
  id,
  title,
  description: 'Count to each target exactly.',
  puzzles: targets.map((target) => ({
    id: `${id}-${target}`,
    title: `Count to ${target}`,
    description: 'One or two steps at a time.',
    difficulty: target < 7 ? 'Easy' : 'Medium',
    definition: `target:${target}`,
    witness: [],
  })),
});

export const SHIPPED = platformEditions(COUNTING, COUNTING_CONTENT, [
  shipped('first-counts', 'First counts', [5, 7, 9]),
  shipped('long-counts', 'Long counts', [11, 13]),
]);

export function shippedEdition(title: string): ContentRevision {
  const found = SHIPPED.revisions.find(
    (row) => storedText(row.title) === title
  );
  if (found === undefined) throw new Error(`No shipped edition ${title}`);
  return found;
}

const OTHER_AUTHOR = '0b000000-0000-4000-8000-00000000000b';

export function published(
  id: string,
  title: string,
  definition: string,
  over: { readonly kind?: ContentKind; readonly owner?: string } = {}
): { document: ContentDocument; revision: ContentRevision } {
  const { kind = 'puzzle', owner = OTHER_AUTHOR } = over;
  return {
    document: {
      id,
      owner_id: owner,
      game_id: COUNTING,
      kind,
      working_draft_id: null,
      published_revision_id: `${id}-edition`,
      publication_count: 1,
      status: 'published',
      published_at: '2023-11-10T09:00:00.000Z',
      deleted_at: null,
    },
    revision: {
      id: `${id}-edition`,
      document_id: id,
      owner_id: owner,
      game_id: COUNTING,
      kind,
      edition: 1,
      title: markWritten('puzzleTitle', title),
      description: markWritten('puzzleDescription', ''),
      difficulty: kind === 'pack' ? '' : 'Easy',
      definition,
      rules_version: 1,
      deleted_at: null,
    },
  };
}

export const draftDocument = (
  id: string,
  kind: ContentKind,
  working: string
): ContentDocument => ({
  id,
  owner_id: STORY_ME,
  game_id: COUNTING,
  kind,
  working_draft_id: working,
  published_revision_id: null,
  publication_count: 0,
  status: 'draft',
  published_at: null,
  deleted_at: null,
});

export const draftCopy = (
  documentId: string,
  id: string,
  title: string,
  definition: string
): ContentDraft => ({
  id,
  document_id: documentId,
  owner_id: STORY_ME,
  parent_id: null,
  title: markWritten('puzzleTitle', title),
  description: markWritten('puzzleDescription', ''),
  difficulty: '',
  definition,
  conflicted: false,
  validation_status: 'unchecked',
  validation_issues: '[]',
  validation_solution: null,
  deleted_at: null,
});

export const packDefinition = (
  puzzles: readonly { readonly document: ContentDocument }[]
): string =>
  JSON.stringify({
    items: puzzles.map(({ document }) => ({
      puzzleId: document.id,
      revisionId: document.published_revision_id,
    })),
  });

export function countingLibrary(
  more: readonly ReturnType<typeof published>[] = [],
  own: Pick<ContentLibrary, 'documents' | 'drafts'> = {
    documents: [],
    drafts: [],
  }
): ContentLibrary {
  return {
    documents: [
      ...own.documents,
      ...more.map((entry) => entry.document),
      ...SHIPPED.documents,
    ],
    drafts: own.drafts,
    revisions: [...more.map((entry) => entry.revision), ...SHIPPED.revisions],
  };
}

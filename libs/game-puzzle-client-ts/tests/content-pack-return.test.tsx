import { afterEach, expect, test } from 'bun:test';
import {
  ContentPlayPacksView,
  packToContinue,
} from '@libs/game-puzzle-client-ts/content-library-hub-view';
import { useLibraryLists } from '@libs/game-puzzle-client-ts/content-library-screen';
import type { AttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import type { ContentAttempt } from '@libs/game-puzzle-shared-ts/attempt-types';
import { platformEditions } from '@libs/game-puzzle-shared-ts/bundled-content';
import type { ContentRevision } from '@libs/game-puzzle-shared-ts/content-types';
import { storedText } from '@libs/moderation-shared-ts/user-written';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createRoot, flush } from 'solid-js';
import { VIEW } from './content-library-fixtures';

afterEach(cleanup);
const game: PuzzleContent = {
  rulesVersion: 1,
  rules: {
    initial: () => ({ accepted: true, state: 'start' }),
    validateDefinition: () => ({ valid: true }),
    validateState: () => ({ valid: true }),
    complete: (_, state) => state === 'done',
    apply: () => ({ accepted: true, state: 'done' }),
  },
};
const gameId = 'counting';
const content = {
  drafts: [],
  ...platformEditions(
    gameId,
    game,
    ['A', 'B'].map((pack) => ({
      id: pack,
      title: 'Pack ' + pack,
      description: '',
      puzzles: [1, 2, 3].map((n) => ({
        id: pack + n,
        title: pack + n,
        description: '',
        difficulty: 'Easy',
        definition: 'Board ' + pack + n,
        witness: [],
      })),
    }))
  ),
};

function row(title: string) {
  const found = content.revisions.find(
    (entry) => storedText(entry.title) === title
  );
  if (!found) throw new Error('Missing fixture ' + title);
  return found;
}
const a = row('Pack A');
const b = row('Pack B');

function attempt(
  pack: ContentRevision,
  title: string,
  order: number
): ContentAttempt {
  const source = row(title);
  return {
    id: 'attempt-' + order,
    owner_id: 'me',
    game_id: gameId,
    source_id: source.id,
    puzzle_id: source.document_id,
    pack_revision_id: pack.id,
    current_position_id: 'position-' + order,
    mode: 'ordinary',
    activity_order: order,
    updated_at: '',
    deleted_at: null,
    rules_version: game.rulesVersion,
  };
}

function completion(source: ContentRevision) {
  return {
    id: 'credit-' + source.id,
    owner_id: 'me',
    attempt_id: 'original',
    position_id: 'solved',
    puzzle_id: source.document_id,
    puzzle_revision_id: source.id,
    statistics: '{}',
    deleted_at: null,
  };
}

function packs(play: AttemptLibrary) {
  return createRoot((dispose) => {
    const lists = useLibraryLists(
      {
        content: () => content,
        play: () => play,
        pages: {
          published: { documents: () => [] },
          owned: { limit: () => 1 },
          attempts: { limit: () => 1 },
        },
      },
      {
        game,
        gameId,
        myId: () => 'me',
        text: {
          title: (entry) => storedText(entry?.title) ?? '',
          description: () => '',
        },
      }
    );
    const bundled = lists.bundled();
    dispose();
    return bundled;
  });
}

test('Continue names the last unfinished board even with no solves or just one pack', () => {
  const items = packs({
    attempts: [attempt(b, 'B3', 3), attempt(a, 'A1', 2)],
    completions: [completion(row('A2'))],
    positions: [],
  });
  const recent = packToContinue(items);
  expect(recent?.id).toBe(b.id);
  expect(recent?.resume).toEqual({
    revisionId: row('B3').id,
    title: 'B3',
    preview: 'Board B3',
  });
  expect(recent?.progress?.segments).toEqual(['open', 'open', 'current']);
  const opened: string[] = [];
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ContentPlayPacksView
        view={{
          ...VIEW,
          bundledPacks: items.filter((pack) => pack.id === b.id),
          onContinuePack: (id) => opened.push(id),
        }}
      />
    </TaskContext>
  ));
  flush();
  const card = screen.getByTestId('content-pack-continue-card');
  expect(card.textContent).toContain('In progress · B3');
  expect(card.textContent).toContain('0 of 3 solved');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(opened).toEqual([b.id]);
});

test('credited replays, older duplicates, finished boards, wrong games and playtests cannot displace saved progress', () => {
  const finished = attempt(b, 'B2', 3);
  const items = packs({
    attempts: [
      { ...attempt(b, 'B1', 9), owner_id: 'other' },
      { ...attempt(b, 'B1', 8), game_id: 'other' },
      { ...attempt(b, 'B1', 7), mode: 'playtest' },
      { ...attempt(b, 'B1', 6), rules_version: 0 },
      attempt(a, 'A2', 5),
      attempt(b, 'B3', 4),
      finished,
      attempt(b, 'B2', 2),
      attempt(a, 'A3', 1),
    ],
    positions: [
      {
        id: finished.current_position_id,
        attempt_id: finished.id,
        owner_id: 'me',
        parent_id: null,
        conflicted: false,
        deleted_at: null,
        history: JSON.stringify({
          entries: [{ action: null, state: 'done' }],
          cursor: 0,
        }),
      },
    ],
    completions: [completion(row('A2')), completion(row('B3'))],
  });
  const current = packToContinue(items);
  expect(current?.id).toBe(a.id);
  expect(current?.resume?.revisionId).toBe(row('A3').id);
  expect(current?.progress?.completed).toBe(1);
  expect(current?.progress?.segments).toEqual(['open', 'done', 'current']);
});

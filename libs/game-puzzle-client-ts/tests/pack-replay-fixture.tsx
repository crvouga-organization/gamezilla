import { expect } from 'bun:test';
import {
  ContentAttemptReplay,
  useContentAttemptRestart,
} from '@libs/game-puzzle-client-ts/content-attempt-restart';
import { useLibraryLists } from '@libs/game-puzzle-client-ts/content-library-screen';
import type { AttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import type { ContentAttempt } from '@libs/game-puzzle-shared-ts/attempt-types';
import type { ContentLibrary } from '@libs/game-puzzle-shared-ts/content-library';
import { markWritten } from '@libs/moderation-shared-ts/user-written';
import {
  type ContentGame,
  ContentGameProvider,
} from '@libs/puzzle-draft-client-ts/game-context';
import {
  ContentLibraryProvider,
  type ContentLibraryState,
} from '@libs/puzzle-draft-client-ts/library-context';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createRoot, createSignal, flush, untrack } from 'solid-js';
import { renderPlace } from './content-library-fixtures';

function unused(): never {
  throw new Error('Unexpected fixture access');
}
function attempt(gameId: string, id: string, position: string): ContentAttempt {
  return {
    id,
    owner_id: 'me',
    puzzle_id: 'puzzle',
    source_id: 'edition',
    game_id: gameId,
    mode: 'ordinary',
    pack_revision_id: 'pack',
    current_position_id: position,
    activity_order: 1,
    rules_version: 1,
    updated_at: '',
    deleted_at: null,
  };
}
function position(row: ContentAttempt, state: string) {
  return {
    id: row.current_position_id,
    attempt_id: row.id,
    owner_id: 'me',
    parent_id: null,
    history: JSON.stringify({ entries: [{ action: null, state }], cursor: 0 }),
    conflicted: false,
    deleted_at: null,
  };
}

function libraryFor(gameId: string, definition: string) {
  const edition = {
    id: 'edition',
    document_id: 'puzzle',
    game_id: gameId,
    owner_id: 'me',
    kind: 'puzzle' as const,
    edition: 1,
    rules_version: 1,
    title: markWritten('puzzleTitle', 'Test'),
    description: markWritten('puzzleDescription', ''),
    difficulty: 'Easy',
    definition,
    deleted_at: null,
  };
  const pack = {
    ...edition,
    id: 'pack',
    document_id: 'pack-document',
    kind: 'pack' as const,
    definition: JSON.stringify({
      items: [{ puzzleId: 'puzzle', revisionId: 'edition' }],
    }),
  };
  return { documents: [], drafts: [], revisions: [pack, edition] };
}

type BoardStates = { definition: string; initial: string; solved: string };

function historyAttempts(
  gameId: string,
  game: PuzzleContent,
  { definition, initial, solved }: BoardStates
) {
  const original = attempt(gameId, 'original', 'first');
  const replay = attempt(gameId, 'replay', 'second');
  const content = libraryFor(gameId, definition);
  return createRoot((dispose) => {
    const [positions, setPositions] = createSignal(
      [position(original, solved), position(replay, initial)],
      { ownedWrite: true }
    );
    const lists = useLibraryLists(
      {
        content: () => content,
        play: () => ({
          attempts: [replay, original],
          positions: positions(),
          completions: [
            {
              id: 'completion',
              owner_id: 'me',
              puzzle_id: 'puzzle',
              puzzle_revision_id: 'edition',
              attempt_id: original.id,
              position_id: 'first',
              statistics: '{}',
              deleted_at: null,
            },
          ],
        }),
        pages: {
          published: { documents: () => [] },
          owned: { limit: () => 32 },
          attempts: { limit: () => 32 },
        },
      },
      {
        gameId,
        game,
        myId: () => 'me',
        text: { title: (row) => row?.id ?? '', description: () => '' },
      }
    );
    flush();
    const attempts = lists.attempts();
    expect(attempts.map((row) => row.completed)).toEqual([false, true]);
    expect(attempts[0]?.pack?.completed).toBe(1);
    setPositions([position(original, initial), position(replay, solved)]);
    flush();
    expect(lists.attempts().map((row) => row.completed)).toEqual([true, false]);
    setPositions([]);
    flush();
    expect(lists.attempts().map((row) => row.completed)).toEqual([false, true]);
    dispose();
    return attempts;
  });
}

export function verifyHistory(
  gameId: string,
  game: PuzzleContent,
  states: BoardStates
) {
  const attempts = historyAttempts(gameId, game, states);
  const opened: string[] = [];
  renderPlace('history', { attempts, onOpenAttempt: (id) => opened.push(id) });
  fireEvent.input(screen.getByLabelText('Search puzzle history'), {
    target: { value: 'pack easy' },
  });
  for (const [filter, id, hidden] of [
    ['In progress', 'replay', 'original'],
    ['Solved', 'original', 'replay'],
  ] as const) {
    fireEvent.click(screen.getByRole('radio', { name: filter }));
    flush();
    expect(screen.queryByTestId('content-attempt-' + hidden)).toBeNull();
    fireEvent.click(screen.getByTestId('content-attempt-' + id));
  }
  expect(opened).toEqual(['replay', 'original']);
  cleanup();
}

export function packFixture(
  gameId: string,
  game: PuzzleContent,
  play: () => AttemptLibrary,
  content: () => ContentLibrary = unused
) {
  const opened: unknown[] = [];
  const data: ContentLibraryState = {
    content,
    play,
    isLoading: unused,
    isFetching: unused,
    get pages(): never {
      return unused();
    },
  };
  const context: ContentGame = {
    id: gameId,
    title: gameId,
    section: 'history',
    content: game,
    get client(): never {
      return unused();
    },
    catalog: { byId: unused },
    open: (target) => opened.push(target),
    back: unused,
  };
  return { data, context, opened };
}

function mountReplay(
  gameId: string,
  game: PuzzleContent,
  original: ContentAttempt,
  play: () => AttemptLibrary
) {
  const { opened, data, context } = packFixture(gameId, game, play);
  const sent: unknown[] = [];
  const mutations: MutationClient = {
    query: unused,
    drain: unused,
    mutate: (mutation, args) => {
      sent.push([mutation.name, args]);
      return Promise.resolve({ ok: true, mutationId: 'restart' });
    },
  };
  let id = 0;
  function Replay() {
    const tools = useContentAttemptRestart(() => original);
    return <ContentAttemptReplay tools={tools} />;
  }
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <MutationClientContext value={mutations}>
        <IdProvider createId={() => 'new-' + String(++id)} random={() => 0.5}>
          <ContentGameProvider value={context}>
            <ContentLibraryProvider value={data}>
              <Replay />
            </ContentLibraryProvider>
          </ContentGameProvider>
        </IdProvider>
      </MutationClientContext>
    </TaskContext>
  ));
  return { opened, sent };
}

export async function verifyReplay(
  gameId: string,
  game: PuzzleContent,
  initial: string,
  solved: string
) {
  const original = attempt(gameId, 'original', 'first');
  const replay = attempt(gameId, 'new-1', 'new-2');
  const [play, setPlay] = createSignal<AttemptLibrary>({
    attempts: [original],
    positions: [position(original, solved)],
    completions: [],
  });
  const { opened, sent } = mountReplay(
    gameId,
    game,
    original,
    untrack(() => play)
  );
  const button = screen.getByTestId('content-play-again');
  fireEvent.click(button);
  flush();
  fireEvent.click(button);
  await Promise.resolve();
  await Promise.resolve();
  flush();
  expect(sent).toEqual([
    [
      'restartPuzzleAttempt',
      { earlierAttemptId: 'original', attemptId: 'new-1', positionId: 'new-2' },
    ],
  ]);
  const current = untrack(play);
  setPlay({ ...current, attempts: [replay, original] });
  flush();
  expect(opened).toEqual([]);
  const afterAttempt = untrack(play);
  setPlay({
    ...afterAttempt,
    positions: [...afterAttempt.positions, position(replay, initial)],
  });
  await waitFor(() =>
    expect(opened).toEqual([{ kind: 'attempt', attemptId: 'new-1' }])
  );
}

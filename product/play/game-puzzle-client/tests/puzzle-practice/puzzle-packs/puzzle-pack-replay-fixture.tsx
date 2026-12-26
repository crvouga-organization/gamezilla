import { expect } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import {
  PuzzlePackAttemptReplay,
  usePuzzlePackAttemptRestart,
} from '@product/game-puzzle-client/puzzle-pack-attempt-restart';
import { useLibraryLists } from '@product/game-puzzle-client/puzzle-packs-library-screen';
import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import { markWritten } from '@product/moderation-shared/user-written';
import {
  type ContentGame,
  ContentGameProvider,
} from '@product/puzzle-draft-client/game-context';
import {
  PuzzlePacksLibraryProvider,
  type PuzzlePacksLibraryState,
} from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createRoot, createSignal, flush } from 'solid-js';
import { renderPlace } from './puzzle-packs-library-fixtures';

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
  game: PuzzlePacks,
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
  game: PuzzlePacks,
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
  game: PuzzlePacks,
  play: () => AttemptLibrary,
  content: () => PuzzlePacksLibrary = unused
) {
  const opened: unknown[] = [];
  const data: PuzzlePacksLibraryState = {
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
  game: PuzzlePacks,
  original: ContentAttempt,
  play: () => AttemptLibrary
) {
  const { opened, data, context } = packFixture(gameId, game, play);
  const sent: unknown[] = [];
  const mutations: MutationClient = {
    query: unused,
    drain: unused,
    mutate: async (mutation, args) => {
      sent.push([mutation.name, args]);
      return { ok: true, mutationId: 'restart' };
    },
  };
  let id = 0;
  function Replay() {
    const tools = usePuzzlePackAttemptRestart(() => original);
    return <PuzzlePackAttemptReplay tools={tools} />;
  }
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <MutationClientContext value={mutations}>
        <IdProvider createId={() => 'new-' + String(++id)} random={() => 0.5}>
          <ContentGameProvider value={context}>
            <PuzzlePacksLibraryProvider value={data}>
              <Replay />
            </PuzzlePacksLibraryProvider>
          </ContentGameProvider>
        </IdProvider>
      </MutationClientContext>
    </TaskContext>
  ));
  return { opened, sent };
}

export async function verifyReplay(
  gameId: string,
  game: PuzzlePacks,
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
  const { opened, sent } = mountReplay(gameId, game, original, play);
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
  setPlay({ ...play(), attempts: [replay, original] });
  flush();
  expect(opened).toEqual([]);
  setPlay({
    ...play(),
    positions: [...play().positions, position(replay, initial)],
  });
  await waitFor(() =>
    expect(opened).toEqual([{ kind: 'attempt', attemptId: 'new-1' }])
  );
}

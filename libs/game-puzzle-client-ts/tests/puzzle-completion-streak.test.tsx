import { afterEach, expect, test } from 'bun:test';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { PuzzleGameProvider } from '@libs/game-puzzle-client-ts/puzzle-game-context';
import {
  usePuzzleAllInteractions,
  usePuzzleInteractions,
} from '@libs/game-puzzle-client-ts/puzzle-play-queries';
import { usePuzzleCompletion } from '@libs/game-puzzle-client-ts/use-puzzle-completion';
import { deriveCurrentStreak } from '@libs/game-puzzle-shared-ts/derive';
import type { PuzzlePlayStatus } from '@libs/game-puzzle-shared-ts/play-attr';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import { createHarnessIds } from '@pkgs/uuid-shared-ts/seeded-create-id';
import { cleanup, render } from '@solidjs/testing-library';
import { type Component, createSignal, flush } from 'solid-js';
import { PUZZLE_NAMESPACE, PUZZLE_TURN_GAMES } from './puzzle-turn-games';
import { slowLocalEngine } from './slow-local-engine';

afterEach(cleanup);

const owner = '22222222-2222-4222-8222-222222222222';
const PLAYED = 40;
const puzzleAt = (index: number) => `${PUZZLE_NAMESPACE}p${index}`;
const lastPuzzle = puzzleAt(PLAYED - 1);

function playedHistory(seed: number) {
  const random = createHarnessIds(seed).random;
  let order = 0;
  const row = (puzzle: string, kind: string) => {
    order += 1;
    const second = Math.floor(order / 3);
    return {
      id: `row-${order}`,
      owner_id: owner,
      puzzle_id: puzzle,
      kind,
      solve_idx: 0,
      uci: null,
      correct: null,
      puzzle_rating: 1200,
      at: new Date(1_760_000_000_000 + second * 1000).toISOString(),
      activity_order: order,
      deleted_at: null,
    };
  };
  return Array.from({ length: PLAYED }, (_, index) => {
    const roll = random();
    const missed = roll < 0.06 ? 'failed' : 'abandoned';
    const outcome = roll > 0.12 || index === PLAYED - 1 ? 'solved' : missed;
    const puzzle = puzzleAt(index);
    return [
      row(puzzle, 'started'),
      row(puzzle, 'moved'),
      row(puzzle, 'moved'),
      row(puzzle, outcome),
    ];
  }).flat();
}

const ratingTables = {
  chess_puzzle_profiles: [
    { id: 'none', rating: 0, rating_deviation: 0, deleted_at: null },
  ],
  chess_puzzle_rating_events: [
    {
      id: 'none',
      owner_id: '',
      puzzle_id: '',
      puzzle_rating: 0,
      outcome: '',
      score_permille: 0,
      rating_before: 0,
      rating_after: 0,
      rating_deviation_before: 0,
      rating_deviation_after: 0,
      at: '',
      deleted_at: null,
    },
  ],
};

function mountSignedIn(
  local: ReturnType<typeof slowLocalEngine>,
  Probe: Component
): void {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, owner);
  render(() => (
    <TurnGamesProvider rules={PUZZLE_TURN_GAMES} presentations={[]}>
      <SecureStorageStoreProvider value={store}>
        <local.Provider>
          <PuzzleGameProvider
            gameId="puzzle-game"
            client={{ Board: () => null }}
          >
            <Probe />
          </PuzzleGameProvider>
        </local.Provider>
      </SecureStorageStoreProvider>
    </TurnGamesProvider>
  ));
}

function mountCompletion(seed: number) {
  const [status, setStatus] = createSignal<PuzzlePlayStatus>('solving');
  const otherPuzzlesRead: string[] = [];
  const local = slowLocalEngine(
    { chess_puzzle_interactions: playedHistory(seed), ...ratingTables },
    (_, rows) => {
      for (const { puzzle_id: id } of rows)
        if (typeof id === 'string' && id !== lastPuzzle)
          otherPuzzlesRead.push(id);
    }
  );
  let completion: ReturnType<typeof usePuzzleCompletion> | undefined;
  mountSignedIn(local, () => {
    const interactions = usePuzzleInteractions(() => lastPuzzle).rows;
    completion = usePuzzleCompletion({
      puzzleId: () => lastPuzzle,
      interactions,
      status,
    });
    return null;
  });
  return {
    completion: () => completion?.(),
    finish: () => {
      setStatus('solved');
      flush();
    },
    answer: local.answer,
    otherPuzzlesRead,
  };
}

function streakOfWholeHistory(seed: number): number {
  const local = slowLocalEngine({
    chess_puzzle_interactions: playedHistory(seed),
  });
  let all: ReturnType<typeof usePuzzleAllInteractions> | undefined;
  mountSignedIn(local, () => {
    all = usePuzzleAllInteractions();
    return null;
  });
  local.answer();
  const rows = all?.rows() ?? [];
  expect(rows).toHaveLength(PLAYED * 4);
  return deriveCurrentStreak(rows);
}

test('solving a puzzle never reads the rest of the history', () => {
  const played = mountCompletion(1);
  played.answer();
  expect(played.completion()).toBeNull();
  expect(played.otherPuzzlesRead).toEqual([]);
});

test.each([1, 2, 3, 5, 8, 13, 21, 34])(
  'the finished puzzle shows the streak of the whole history at seed %i',
  (seed) => {
    const played = mountCompletion(seed);
    played.answer();
    played.finish();
    expect(played.completion()?.streak).toBe(streakOfWholeHistory(seed));
  }
);

test('a finished puzzle shows no streak until its history has been read', () => {
  const played = mountCompletion(1);
  played.finish();
  expect(played.completion()).toBeNull();
  played.answer();
  expect(played.completion()?.streak).toBeGreaterThan(0);
});

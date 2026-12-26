import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { PuzzleGameProvider } from '@product/game-puzzle-client/puzzle-feed-game-context';
import { usePuzzleEntity } from '@product/game-puzzle-client/puzzle-feed-play-queries';
import { usePuzzlePackChoiceReady } from '@product/game-puzzle-client/use-puzzle-pack-choice-ready';
import { usePuzzleProfileRatings } from '@product/game-puzzle-client/use-puzzle-profile-ratings';
import { puzzleOwnerKey } from '@product/game-puzzle-shared/puzzle-namespace';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import { PUZZLE_NAMESPACE, PUZZLE_TURN_GAMES } from './puzzle-turn-games';
import { slowLocalEngine } from './slow-local-engine';

afterEach(cleanup);

function mountPuzzleHook(
  local: ReturnType<typeof slowLocalEngine>,
  Probe: () => null
): void {
  renderWithI18n(() => (
    <TurnGamesProvider rules={PUZZLE_TURN_GAMES} presentations={[]}>
      <local.Provider>
        <PuzzleGameProvider gameId="puzzle-game" client={{ Board: () => null }}>
          <Probe />
        </PuzzleGameProvider>
      </local.Provider>
    </TurnGamesProvider>
  ));
}

test('the profile rating reports loading, not an unrated provisional player, until the read answers', () => {
  const local = slowLocalEngine({
    chess_puzzle_profiles: [
      {
        id: puzzleOwnerKey(PUZZLE_NAMESPACE, 'alice'),
        rating: 1900,
        rating_deviation: 60,
        deleted_at: null,
      },
    ],
  });
  let read: ReturnType<typeof usePuzzleProfileRatings> | undefined;
  mountPuzzleHook(local, () => {
    read = usePuzzleProfileRatings(() => 'alice');
    return null;
  });
  expect(read?.isLoading()).toBe(true);
  local.answer();
  expect(read?.isLoading()).toBe(false);
  expect(read?.profileRating()).toBe(1900);
  expect(read?.provisional()).toBe(false);
});

test('a puzzle is loading, and is not fetched from the server, until the local read answers', () => {
  const local = slowLocalEngine({
    chess_puzzles: [
      {
        id: 'p1',
        fen: '8/8/8/8/8/8/8/K6k w - - 0 1',
        moves: 'a1a2',
        rating: 1500,
        rating_deviation: 80,
        themes: '[]',
        deleted_at: null,
      },
    ],
  });
  let entity: ReturnType<typeof usePuzzleEntity> | undefined;
  mountPuzzleHook(local, () => {
    entity = usePuzzleEntity(() => 'p1');
    return null;
  });
  expect(entity?.isLoading).toBe(true);
  expect(local.subscribed()).toEqual([]);
  local.answer();
  expect(entity?.isLoading).toBe(false);
  expect(entity?.rating).toBe(1500);
  expect(local.subscribed()).toEqual([]);
});

test('a pack choice is not ready until the pack edition read answers', () => {
  const local = slowLocalEngine({
    puzzle_content_revisions: [
      {
        id: 'published-pack',
        definition: JSON.stringify({
          items: [{ puzzleId: 'first', revisionId: 'first-puzzle' }],
        }),
        deleted_at: null,
      },
    ],
  });
  let ready: (() => boolean) | undefined;
  mountPuzzleHook(local, () => {
    ready = usePuzzlePackChoiceReady(
      () => 'first-puzzle',
      () => 'published-pack'
    );
    return null;
  });
  expect(ready?.()).toBe(false);
  local.answer();
  expect(ready?.()).toBe(true);
});

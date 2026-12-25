import { expect, test } from 'bun:test';
import { PUZZLE_PRIVACY } from '@libs/game-puzzle-shared-ts/puzzle-account-privacy';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { FIRST_DAILY_DAY } from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { dailyWorld, envAt, PERFECT, runStamped, time } from './daily-world';

const { db, solve, results } = dailyWorld();

const noRooms = () =>
  Promise.reject(new Error('Erasing puzzle results needs no room'));
const ROOMS: Parameters<typeof PUZZLE_PRIVACY.erase>[1] = {
  read: noRooms,
  hasAuthority: noRooms,
  setAvailability: noRooms,
  send: noRooms,
  disconnect: noRooms,
  sendAndDisconnect: noRooms,
  eraseIdentity: noRooms,
};

type Kept = {
  readonly owner_id: string | null;
  readonly best_moves: number | null;
  readonly best_duration_ms: number | null;
};

test('erasing an account empties its results and personal bests only', async () => {
  const start = time(FIRST_DAILY_DAY, '10:00:00.000');
  for (const actor of ['alice', 'bob'])
    await solve({
      attempt: `try-${actor}`,
      puzzle: 'one',
      from: start,
      steps: PERFECT,
      actor,
    });
  await runStamped(db(), envAt(start + 60_000), (ctx) =>
    PUZZLE_PRIVACY.erase(ctx, ROOMS)
  );
  expect(await results()).toEqual([]);
  expect(await results('bob')).toHaveLength(1);
  const bests = await db().query(
    sql<Kept>`SELECT owner_id, best_moves, best_duration_ms FROM puzzle_content_completions ORDER BY attempt_id`
  );
  expect(bests).toEqual([
    { owner_id: null, best_moves: null, best_duration_ms: null },
    { owner_id: 'bob', best_moves: 2, best_duration_ms: 2000 },
  ]);
  const [erased] = await db().query(
    sql<{
      readonly puzzle_id: string | null;
      readonly finished_at: string | null;
      readonly duration_ms: number | null;
    }>`SELECT puzzle_id, finished_at, duration_ms FROM puzzle_content_daily_results WHERE owner_id IS NULL`
  );
  expect(erased).toEqual({
    puzzle_id: null,
    finished_at: null,
    duration_ms: null,
  });
});

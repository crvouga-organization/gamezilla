import { expect, test } from 'bun:test';
import { newestFirst } from '@product/game-puzzle-shared/attempt-library';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';

const attempt = (
  id: string,
  activity_order: number,
  updated_at: string
): ContentAttempt => ({
  id,
  owner_id: 'bob',
  puzzle_id: 'puzzle',
  source_id: 'source',
  game_id: 'pile',
  mode: 'ordinary',
  pack_revision_id: null,
  current_position_id: `position-${id}`,
  activity_order,
  rules_version: 1,
  deleted_at: null,
  updated_at,
});

const EARLY = '2026-10-24T00:00:00.000Z';
const LATE = '2026-10-25T00:00:00.000Z';

test('the newest attempt is the one played, then changed, last, on every device', () => {
  const newest = [
    attempt('a', 2, EARLY),
    attempt('c', 1, LATE),
    attempt('d', 1, EARLY),
    attempt('b', 1, EARLY),
  ];
  expect(newest.toReversed().toSorted(newestFirst)).toEqual(newest);
  expect(newest.toSorted(newestFirst)).toEqual(newest);
  for (const one of newest) expect(newestFirst(one, one)).toBe(0);
});

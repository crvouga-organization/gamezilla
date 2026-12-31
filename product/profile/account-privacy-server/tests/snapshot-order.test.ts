import { expect, test } from 'bun:test';
import { inStableOrder } from '@product/account-privacy-server/snapshot-order';

const EARLIER = { id: 'b', created_at: '2026-01-01', owner_id: 'ada' };
const LATER = { id: 'a', created_at: '2026-01-02', owner_id: 'ada' };
const SAME_TIME = { id: 'c', created_at: '2026-01-01', owner_id: 'ada' };

// regression: personal-data-export-rows-in-heap-order
test('a personal-data snapshot lists the rows of every table alike, whatever order the database returned', () => {
  const read = (rows: readonly unknown[]) => ({
    games: { played: rows },
    profile: [{ username: 'ada' }, { city: 'Home' }],
    interests: ['reading', 'walking'],
  });
  const one = inStableOrder(read([LATER, SAME_TIME, EARLIER]));
  const other = inStableOrder(read([SAME_TIME, EARLIER, LATER]));
  expect(one).toEqual(other);
  expect(one).toEqual({
    games: { played: [EARLIER, SAME_TIME, LATER] },
    profile: [{ username: 'ada' }, { city: 'Home' }],
    interests: ['reading', 'walking'],
  });
});

test('a personal-data snapshot keeps empty tables and every copy of a repeated row', () => {
  expect(inStableOrder({ games: [], played: [LATER, EARLIER, LATER] })).toEqual(
    { games: [], played: [EARLIER, LATER, LATER] }
  );
});

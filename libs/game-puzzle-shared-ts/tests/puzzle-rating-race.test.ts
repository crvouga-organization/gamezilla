import { expect, setDefaultTimeout, test } from 'bun:test';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';
import fc from 'fast-check';
import {
  type Attempt,
  env,
  openDb,
  rate,
  readEvents,
  readProfile,
  SOLVED_P1,
} from './rating-attempt-fixture';

setDefaultTimeout(30_000);

async function raceReplay(db: SqlClient, attempt: Attempt) {
  const delayed = wrapMutationDb(db, env(attempt.atMs + 1));
  let interleaved = false;
  const tx: MutationDb = {
    run: (query) => delayed.tx.run(query),
    query: async (query) => {
      const rows = await delayed.tx.query(query);
      if (
        !interleaved &&
        query.sql.includes('FROM chess_puzzle_rating_events')
      ) {
        interleaved = true;
        await rate(db, attempt);
      }
      return rows;
    },
  };
  await rate(tx, { ...attempt, atMs: attempt.atMs + 1 });
  expect(interleaved).toBe(true);
  return delayed.getCapture().tables;
}

test('a duplicate solve paused at the event check cannot advance the profile beyond its sole event', async () => {
  const db = await openDb();
  try {
    const writes = await raceReplay(db, SOLVED_P1);
    const events = await readEvents(db);
    expect(events).toHaveLength(1);
    expect(events[0]?.rating_after).toBeGreaterThan(1500);
    expect((await readProfile(db))[0]?.rating).toBe(events[0]?.rating_after);
    expect(writes).not.toContain('chess_puzzle_profiles');
  } finally {
    await db.disconnect();
  }
});

test('interleaved duplicate attempts agree with the serial first-result ledger at every prefix', async () => {
  const input = fc.record({
    puzzleRating: fc.integer({ min: 400, max: 3000 }),
    solved: fc.boolean(),
  });
  await assertProperty(
    'one rating transition per puzzle despite concurrent delivery',
    fc.asyncProperty(
      fc.array(input, { minLength: 2, maxLength: 6 }),
      async (attempts) => {
        const serial = await openDb();
        const raced = await openDb();
        try {
          for (const [i, { puzzleRating, solved }] of attempts.entries()) {
            const attempt: Attempt = {
              attemptKey: `first-${i}`,
              puzzleId: `p${i}`,
              puzzleRating,
              outcome: solved ? 'solved' : 'failed',
              scorePermille: solved ? 1000 : 0,
              atMs: SOLVED_P1.atMs + i * 1000,
            };
            await rate(serial, attempt);
            await raceReplay(raced, attempt);
            expect(await readEvents(raced)).toEqual(await readEvents(serial));
            expect(await readProfile(raced)).toEqual(await readProfile(serial));
          }
        } finally {
          await serial.disconnect();
          await raced.disconnect();
        }
      }
    ),
    { maxRuns: 20 }
  );
});

test('concurrent first ratings of different puzzles roll back a lost profile insert and allow a clean retry', async () => {
  const db = await openDb();
  const attempt = {
    ...SOLVED_P1,
    puzzleId: 'p2',
    attemptKey: 'first-p2',
    atMs: SOLVED_P1.atMs + 1,
  };
  try {
    await rate(db, SOLVED_P1);
    const existing = await readProfile(db);
    await expect(
      db.transaction((tx) =>
        rate(
          {
            run: (query) =>
              new Promise((resolve) => {
                resolve(tx.run(query));
              }),
            query: async (query) => {
              return query.sql.includes('FROM chess_puzzle_profiles')
                ? []
                : tx.query(query);
            },
          },
          attempt
        )
      )
    ).rejects.toThrow('Puzzle rating changed');
    expect(await readProfile(db)).toEqual(existing);
    expect(await readEvents(db)).toHaveLength(1);
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM chess_puzzle_interactions WHERE puzzle_id = 'p2'`
      )
    ).toEqual([]);
    await rate(db, attempt);
    const events = await readEvents(db);
    expect(events).toHaveLength(2);
    expect(events[1]?.rating_before).toBe(existing[0]?.rating);
    expect((await readProfile(db))[0]?.rating).toBe(events[1]?.rating_after);
  } finally {
    await db.disconnect();
  }
});

test('a losing attempt key cannot rate a different puzzle or overwrite its first outcome', async () => {
  for (const puzzleId of ['p1', 'p2']) {
    const db = await openDb();
    try {
      let interleaved = false;
      const delayed: MutationDb = {
        query: (query) => db.query(query),
        run: async (query) => {
          if (
            !interleaved &&
            query.sql.includes('INSERT INTO chess_puzzle_interactions') &&
            !query.sql.includes('uci')
          ) {
            interleaved = true;
            await rate(db, SOLVED_P1);
          }
          return db.run(query);
        },
      };
      await expect(
        rate(delayed, {
          ...SOLVED_P1,
          puzzleId,
          outcome: puzzleId === 'p1' ? 'abandoned' : 'solved',
          scorePermille: puzzleId === 'p1' ? 0 : 1000,
        })
      ).rejects.toThrow('The attempt already has its first result.');
      expect(interleaved).toBe(true);
      const events = await readEvents(db);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ puzzle_id: 'p1', outcome: 'solved' });
      expect((await readProfile(db))[0]?.rating).toBe(events[0]?.rating_after);
    } finally {
      await db.disconnect();
    }
  }
});

test('a stale rating, deviation or volatility rolls the entire attempt back', async () => {
  const db = await openDb();
  try {
    await rate(db, SOLVED_P1);
    const original = await readProfile(db);
    const events = await readEvents(db);
    for (const change of [
      sql`UPDATE chess_puzzle_profiles SET rating = rating + 1`,
      sql`UPDATE chess_puzzle_profiles SET rating_deviation = rating_deviation + 1`,
      sql`UPDATE chess_puzzle_profiles SET volatility_micros = volatility_micros + 1`,
    ]) {
      await expect(
        db.transaction((tx) =>
          rate(
            {
              run: (query) => tx.run(query),
              query: async (query) => {
                const rows = await tx.query(query);
                if (query.sql.includes('FROM chess_puzzle_profiles'))
                  await tx.run(change);
                return rows;
              },
            },
            { ...SOLVED_P1, attemptKey: 'second', puzzleId: 'p2' }
          )
        )
      ).rejects.toThrow('Puzzle rating changed');
      expect(await readProfile(db)).toEqual(original);
      expect(await readEvents(db)).toEqual(events);
      expect(
        await db.query(
          sql<{
            id: string;
          }>`SELECT id FROM chess_puzzle_interactions WHERE puzzle_id = 'p2'`
        )
      ).toEqual([]);
    }
  } finally {
    await db.disconnect();
  }
});

test('a losing concurrent attempt sorts after the rated outcome even with the same timestamp and earlier key', async () => {
  const db = await openDb();
  try {
    let paused = false;
    const loser: Attempt = {
      ...SOLVED_P1,
      attemptKey: 'earlier-p1',
      outcome: 'abandoned',
      scorePermille: 0,
    };
    await rate(
      {
        run: async (query) => {
          const result = await db.run(query);
          if (
            !paused &&
            query.sql.includes('INSERT INTO chess_puzzle_interactions') &&
            !query.sql.includes('uci')
          ) {
            paused = true;
            await rate(db, SOLVED_P1);
          }
          return result;
        },
        query: async (query) => {
          return db.query(query);
        },
      },
      loser
    );
    expect(paused).toBe(true);
    const history = () =>
      db.query(sql<{ kind: string; activity_order: number }>`
      SELECT kind,activity_order FROM chess_puzzle_interactions WHERE kind <> 'moved'
      ORDER BY activity_order, "at", id`);
    const first = await history();
    expect(first.map((row) => row.kind)).toEqual(['solved', 'abandoned']);
    expect(first[1]?.activity_order).toBeGreaterThan(
      first[0]?.activity_order ?? Infinity
    );
    await rate(db, loser);
    await rate(db, SOLVED_P1);
    expect(await history()).toEqual(first);
    expect(await readEvents(db)).toHaveLength(1);
    expect((await readEvents(db))[0]?.outcome).toBe('solved');
  } finally {
    await db.disconnect();
  }
});

test('a lost interaction during concurrent ordering rolls back the unranked attempt', async () => {
  const db = await openDb();
  try {
    await rate(db, SOLVED_P1);
    const events = await readEvents(db);
    await expect(
      db.transaction((tx) =>
        rate(
          {
            run: (query) => tx.run(query),
            query: async (query) => {
              if (
                query.sql.includes('FROM chess_puzzle_rating_events') ||
                query.sql.includes('UPDATE chess_puzzle_interactions')
              ) {
                return [];
              }
              return tx.query(query);
            },
          },
          {
            ...SOLVED_P1,
            attemptKey: 'losing',
            outcome: 'abandoned',
            scorePermille: 0,
          }
        )
      )
    ).rejects.toThrow('Lost concurrent puzzle result.');
    expect(await readEvents(db)).toEqual(events);
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM chess_puzzle_interactions WHERE kind='abandoned'`
      )
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

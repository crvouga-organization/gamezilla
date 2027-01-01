import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import sql from '@platform/sql-shared/sql';
import {
  archiveMultiplayerGame,
  hydrateSettledGamePgn,
  isUnstartedAbort,
  readAndPrepareEnd,
} from '@product/match-history-shared/match-history-archive';
import { MATCH_HISTORY_DOMAIN } from '@product/match-history-shared/match-history-tables';
import { openConformanceDb } from '@product/permissions-shared/world';

const NOW_ISO = '2026-12-30T12:00:00.000Z';

const MATCH_HISTORY_TEST_TABLES = [
  defineTable({
    domain: MATCH_HISTORY_DOMAIN,
    name: 'match_history',
    columns: {
      white_id: 'text',
      black_id: 'text',
      rematch_of: 'text',
      meta: 'integer',
      ratings: 'integer',
      payload: 'text',
    },
    indexes: [
      ['white_id', 'created_at'],
      ['black_id', 'created_at'],
    ],
  }),
  defineTable({
    domain: MATCH_HISTORY_DOMAIN,
    name: 'match_history_extra_seats',
    columns: {
      match_id: 'text',
      owner_id: 'text',
      seat: 'integer',
      ended_at: 'timestamp',
    },
    uniqueIndexes: [['match_id', 'seat']],
    indexes: [['owner_id', 'ended_at']],
  }),
  defineTable({
    domain: 'chess',
    name: 'chess_multiplayer_games',
    columns: { turn_times: 'text' },
  }),
] as const;

const ABORT_ARCHIVE_BASE = {
  id: 'm-abort-0',
  white_id: 'alice',
  black_id: 'bob',
  red_id: null,
  blue_id: null,
  rematch_of: null,
  fen: 'start',
  pgn: '',
  revision: 0,
  outcome: 'aborted' as const,
  winners: null,
  reason: 'abort',
  time_control: 'connect-four/5+0',
  stand_ins: null,
  white_rating: '1500',
  black_rating: '1500',
  white_rating_diff: null,
  black_rating_diff: null,
};

const ABORT_ARCHIVE_CASES = [
  { ...ABORT_ARCHIVE_BASE, id: 'm-abort-0', revision: 0, skip: true },
  {
    ...ABORT_ARCHIVE_BASE,
    id: 'm-abort-1',
    revision: 1,
    pgn: '1. e4',
    skip: true,
  },
  {
    ...ABORT_ARCHIVE_BASE,
    id: 'm-abort-3p-2',
    red_id: 'carol',
    revision: 2,
    skip: true,
  },
  {
    ...ABORT_ARCHIVE_BASE,
    id: 'm-abort-4p-3',
    red_id: 'carol',
    blue_id: 'dave',
    revision: 3,
    skip: true,
  },
  {
    ...ABORT_ARCHIVE_BASE,
    id: 'm-abort-2',
    revision: 2,
    pgn: '1. e4 e5',
    skip: false,
  },
  {
    ...ABORT_ARCHIVE_BASE,
    id: 'm-win-2',
    revision: 2,
    pgn: '1. e4 e5',
    outcome: 'white' as const,
    reason: 'resignation',
    skip: false,
  },
  {
    ...ABORT_ARCHIVE_BASE,
    id: 'm-draw-2',
    revision: 2,
    pgn: '1. e4 e5',
    outcome: 'draw' as const,
    reason: 'agreement',
    skip: false,
  },
  {
    ...ABORT_ARCHIVE_BASE,
    id: 'm-timeout-3',
    revision: 3,
    pgn: '1. e4 e5 2. Nf3',
    outcome: 'black' as const,
    reason: 'timeout',
    skip: false,
  },
] as const;

test('Item AE: unstarted aborts skip archiving, turn-time reads, and PGN hydration while finished games archive', async () => {
  const db = await openConformanceDb([...MATCH_HISTORY_TEST_TABLES]);
  try {
    let reads = 0;
    const countingTx = {
      run: (q: Parameters<typeof db.run>[0]) => db.run(q),
      query: async <T extends Record<string, unknown>>(
        q: Parameters<typeof db.query<T>>[0]
      ) => {
        reads += 1;
        return db.query<T>(q);
      },
    };
    for (const c of ABORT_ARCHIVE_CASES) {
      expect(isUnstartedAbort(c)).toBe(c.skip);
      const prepared = await readAndPrepareEnd(countingTx, c, {
        turnTime: undefined,
        isDaily: false,
        stakes: 'rated',
        nowMs: Date.parse(NOW_ISO),
        toClocks: () => undefined,
      });
      await prepared.archive();
      await archiveMultiplayerGame(countingTx, c, {
        stakes: 'rated',
        nowMs: Date.parse(NOW_ISO),
      });
      expect(
        await hydrateSettledGamePgn(countingTx, { ...c, pgn: '' })
      ).toEqual({ ...c, pgn: c.skip ? '' : c.pgn });
    }
    expect(reads).toBe(8);
    const archivedIds = (
      await db.query(
        sql<{ id: string }>`SELECT id FROM match_history ORDER BY id`
      )
    ).map((r) => r.id);
    expect(archivedIds).toEqual([
      'm-abort-2',
      'm-draw-2',
      'm-timeout-3',
      'm-win-2',
    ]);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM match_history_extra_seats`
      )
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

import { expect, test } from 'bun:test';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingRestrictions,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { waitingPartitions } from '@platform/matchmaking-sql-shared/waiting-partitions';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql, { Sql } from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type RegisteredTurnGame,
} from '@platform/turn-game-shared/game-rules';
import { authExternalAccounts } from '@product/auth-shared/tables';
import { friendsBlocks } from '@product/friends-shared/tables';
import {
  OPPONENT_POOL_KEY,
  OPPONENT_RATING_KEY,
  OPPONENT_SEARCH_FORMULAS,
  OPPONENT_TIME_CONTROL_KEY,
  opponentPool,
  opponentPoolSignature,
} from '@product/game-matchmaking-search-shared/search-config';
import { scheduleFormationRetry } from '@product/game-matchmaking-shared/formation-retry';
import { offeredMatchChoices } from '@product/game-matchmaking-shared/match-choice';
import {
  acceptGameMatch,
  formGameMatches,
} from '@product/game-matchmaking-shared/match-handoff';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { ownGamesSql } from '@product/match-history-shared/match-history-query-sql';
import { openConformanceDb } from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { countingRules } from './counting-rules';

function game(id: string, unprefixed: boolean): RegisteredTurnGame {
  return {
    rules: countingRules(id),
    capabilities: {
      matchmaking: {
        clockChoices: true as const,
        ...(unprefixed ? { customIncrement: true as const } : {}),
        namespace: unprefixed ? '' : `${id}/`,
        notice: {
          side: (side) => side,
          ending: () => undefined,
          timeoutDraw: () => 'drawn on time',
        },
      },
      history: { record: () => '' },
    },
    ...(unprefixed ? { unprefixedNamespace: true as const } : {}),
  };
}
const rules = createTurnGames([game('first', true), game('second', false)]);

const TABLES = [
  ...MULTIPLAYER_TABLES,
  ...SPACES_TABLES,
  friendsBlocks,
  authExternalAccounts,
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingRestrictions,
  matchmakingWaiting,
];

async function seedLease(db: SqlTx, owner: string, search: string) {
  await db.run(
    sql`INSERT INTO spaces (id,host_member_id) VALUES (${owner},${owner})`
  );
  await db.run(sql`INSERT INTO chess_opponent_searches (id,owner_id,search_id,space_id,lease_until_ms,standing)
    VALUES (${owner},${owner},${search},${owner},${ports.nowMs + 30000},'waiting')`);
}

async function seedWaiting(
  db: SqlClient,
  waitingPools: readonly string[]
): Promise<void> {
  for (const [index, signature] of waitingPools.entries()) {
    const owner = `waiting-${String(index)}`;
    const searchId = `search-${owner}`;
    await seedLease(db, owner, searchId);
    await db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
      VALUES (${owner}, ${searchId}, ${true})`);
    await db.run(sql`INSERT INTO matchmaking_waiting (id, owner_id, partition_signature, group_size, joined_at, data, formulas)
      VALUES (${searchId}, ${owner}, ${signature}, ${2}, ${0}, ${'{}'}, ${'[]'})`);
  }
}

async function recordingTx(waitingPools: readonly string[]) {
  const db = await openConformanceDb(TABLES);
  await reconcileOutbox(db);
  await seedWaiting(db, waitingPools);
  const statements: string[] = [];
  const tx: SqlTx = {
    query: (query) => {
      statements.push(query.sql);
      return db.query(query);
    },
    run: (query) => {
      statements.push(query.sql);
      return db.run(query);
    },
  };
  const passes = () =>
    statements.filter((text) => text.includes('matchmaking_active_partitions'))
      .length;
  return { db, tx, statements, passes };
}

test('only a pool that can fill every seat can advance to pairing', async () => {
  const full = opponentPoolSignature('5+0', rules);
  const partial = opponentPoolSignature('second/3+0', rules);
  const { db } = await recordingTx([full, full, partial]);
  try {
    expect(await waitingPartitions(db, [2, 4])).toEqual(new Set([full]));
    await db.run(
      sql`UPDATE matchmaking_owners SET available = ${false} WHERE id = ${'waiting-1'}`
    );
    expect(await waitingPartitions(db, 2)).toEqual(new Set());
  } finally {
    await db.disconnect();
  }
});

const ports = {
  nowMs: Date.parse('2026-10-01T00:00:00.000Z'),
  createId: () => 'id',
};

// regression: matchmaking-formation-pass-per-time-control
test('a formation pass costs nothing for time controls nobody is waiting in', async () => {
  expect(offeredMatchChoices(rules).length).toBeGreaterThanOrEqual(20);
  const idle = await recordingTx([]);
  try {
    await formGameMatches(idle.tx, ports, rules);
    expect(idle.passes()).toBe(0);
    expect(idle.statements.length).toBeLessThanOrEqual(1);
  } finally {
    await idle.db.disconnect();
  }
});

test('incomplete pools never start a formation pass or lock waiting people', async () => {
  const waiting = await recordingTx([
    opponentPoolSignature('5+0', rules),
    opponentPoolSignature('second/3+0', rules),
  ]);
  try {
    await formGameMatches(waiting.tx, ports, rules);
    expect(waiting.passes()).toBe(0);
    expect(waiting.statements).toHaveLength(1);
  } finally {
    await waiting.db.disconnect();
  }
});

// regression: match-formation-redundant-round-trips
test('accepting a pair reads its histories once and inserts both player pointers together', async () => {
  const pass = await recordingTx([]);
  try {
    await acceptGameMatch(
      pass.tx,
      {
        matchId: 'accepted-pair',
        participants: ['alice', 'bob'].map((ownerId) => ({
          id: ownerId,
          ownerId,
          joinedAtMs: ports.nowMs,
          data: { 'chess/time-control': '5+0' },
          metadata: null,
        })),
      },
      { ...ports, tieBreak: () => true },
      rules
    );
    expect(
      await pass.db.query(
        sql<{
          id: string;
          match_id: string | null;
        }>`SELECT id, match_id FROM chess_multiplayer_games`
      )
    ).toEqual([{ id: 'accepted-pair', match_id: null }]);
    const histories = pass.statements.filter(
      (query) =>
        query.includes('FROM chess_multiplayer_games') &&
        !query.includes('match_id =') &&
        !query.includes('INSERT INTO chess_multiplayer_players')
    );
    expect(histories).toHaveLength(2);
    expect(
      histories.filter((query) => query.includes("outcome = 'ongoing'"))
    ).toHaveLength(1);
    expect(histories.filter((query) => query.includes('SUM('))).toHaveLength(1);
    expect(
      pass.statements.filter((query) =>
        query.includes('INSERT INTO chess_multiplayer_players')
      )
    ).toHaveLength(1);
    expect(
      pass.statements.filter((query) =>
        query.includes('INSERT INTO chess_opponent_searches')
      )
    ).toHaveLength(1);
    expect(
      pass.statements.filter((query) =>
        query.includes('SELECT w.id, w.data, w.metadata')
      )
    ).toHaveLength(0);
  } finally {
    await pass.db.disconnect();
  }
});

async function yieldMicrotasks(steps: number): Promise<void> {
  for (let i = 0; i < steps; i += 1) await Promise.resolve();
}

function createWaveTrackedTx(db: SqlTx, onWave?: (wave: number) => void) {
  let inFlight = 0;
  let waves = 0;
  const track = async <T>(work: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) {
      waves += 1;
      onWave?.(waves);
    }
    inFlight += 1;
    await yieldMicrotasks(2);
    try {
      return await work();
    } finally {
      inFlight -= 1;
    }
  };
  return {
    tx: {
      query: (q) => track(() => db.query(q)),
      run: (q) => track(() => db.run(q)),
    } satisfies SqlTx,
    waves: () => waves,
  };
}

test.each([
  { clock: '5+0', monitor: false },
  { clock: '5+7', monitor: false },
  { clock: '5+0', monitor: true },
])(
  'forming a ready pair at $clock (monitor $monitor) keeps the lock, reads and writes in shared waves',
  async ({ clock, monitor }) => {
    const signature = opponentPoolSignature(clock, rules, monitor);
    const pass = await recordingTx([]);
    const data = JSON.stringify({
      [OPPONENT_POOL_KEY]: opponentPool(clock, rules, monitor),
      [OPPONENT_RATING_KEY]: 1500,
      [OPPONENT_TIME_CONTROL_KEY]: clock,
    });
    const formulas = JSON.stringify(OPPONENT_SEARCH_FORMULAS);
    try {
      for (const [index, owner] of ['alice', 'bob'].entries()) {
        if (monitor)
          await pass.db.run(sql`INSERT INTO auth_external_accounts (id,user_id,provider,external_id)
          VALUES (${owner},${owner},'idp',${`synthetic-monitor:${owner}`})`);
        const searchId = `search-${owner}`;
        await seedLease(pass.db, owner, searchId);
        await pass.db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
        VALUES (${owner}, ${searchId}, ${true})`);
        await pass.db.run(sql`INSERT INTO matchmaking_waiting (id, owner_id, partition_signature, group_size, joined_at, accepted_order, data, formulas)
        VALUES (${searchId}, ${owner}, ${signature}, ${2}, ${ports.nowMs}, ${index}, ${data}, ${formulas})`);
      }
      const tracked = createWaveTrackedTx(pass.db);
      const matched = await formGameMatches(
        tracked.tx,
        {
          ...ports,
          duringWrites: (tx) => scheduleFormationRetry(tx, ports.nowMs),
        },
        rules
      );
      expect(matched).toEqual(['alice', 'bob']);
      expect(tracked.waves()).toBeLessThanOrEqual(4);
    } finally {
      await pass.db.disconnect();
    }
  }
);

// regression: match-formation-waits-on-independent-writes
test('accepting a pair pipelines reads and writes into two waves and stamps the match event with live serverNow', async () => {
  const pass = await recordingTx([]);
  try {
    let clockMs = ports.nowMs;
    const tracked = createWaveTrackedTx(pass.db, () => {
      clockMs += 40;
    });
    let ids = 0;
    await acceptGameMatch(
      tracked.tx,
      {
        matchId: 'pipelined-pair',
        participants: ['alice', 'bob'].map((ownerId) => ({
          id: ownerId,
          ownerId,
          joinedAtMs: ports.nowMs,
          data: { 'chess/time-control': '5+0' },
          metadata: null,
        })),
      },
      {
        nowMs: ports.nowMs,
        serverNow: () => new Date(clockMs),
        tieBreak: () => true,
        createId: () => `id-${++ids}`,
      },
      rules
    );
    expect(tracked.waves()).toBeLessThanOrEqual(2);
    const events = await pass.db.query(sql<{ available_at: string }>`
      SELECT available_at FROM outbox_events WHERE type = ${'chess-match/game-changed'}`);
    expect(events).toHaveLength(1);
    expect(Date.parse(events[0]?.available_at ?? '')).toBeGreaterThan(
      ports.nowMs
    );
  } finally {
    await pass.db.disconnect();
  }
});

test('accepting a daily pair stamps multiplayer-notices with live serverNow rather than pre-read nowMs', async () => {
  const pass = await recordingTx([]);
  try {
    let clockMs = ports.nowMs;
    const tracked = createWaveTrackedTx(pass.db, () => {
      clockMs += 40;
    });
    let ids = 0;
    await acceptGameMatch(
      tracked.tx,
      {
        matchId: 'daily-pair',
        participants: ['alice', 'bob'].map((ownerId) => ({
          id: ownerId,
          ownerId,
          joinedAtMs: ports.nowMs,
          data: { 'chess/time-control': '1d' },
          metadata: null,
        })),
      },
      {
        nowMs: ports.nowMs,
        serverNow: () => new Date(clockMs),
        tieBreak: () => true,
        createId: () => `id-${++ids}`,
      },
      rules
    );
    const notices = await pass.db.query(sql<{ available_at: string }>`
      SELECT available_at FROM outbox_events WHERE type = ${'chess.outbox/multiplayer-notices'}`);
    expect(notices).toHaveLength(1);
    expect(Date.parse(notices[0]?.available_at ?? '')).toBeGreaterThan(
      ports.nowMs
    );
  } finally {
    await pass.db.disconnect();
  }
});

test('only opted-in clocks offer whole-second increments on realtime bases', () => {
  const ids = new Map(
    offeredMatchChoices(rules).map((choice) => [choice.id, choice.ratingPool])
  );
  expect(ids.get('1+2')).toBe('bullet');
  expect(ids.get('1+3')).toBe('blitz');
  expect(ids.get('5+5')).toBe('rapid');
  expect(ids.get('15+15')).toBe('classical');
  expect(ids.has('30+30')).toBe(true);
  for (const id of ['4+0', '1d+1', '5+31', '5+-1', '5+01', 'second/5+7'])
    expect(ids.has(id)).toBe(false);
});

test.each([null, 'legacy-match'])(
  'formation retries and history use the same identity with stored match_id %s',
  async (matchId) => {
    const { db, tx, statements } = await recordingTx([]);
    try {
      await db.run(sql`INSERT INTO chess_multiplayer_games (id, match_id, white_id, black_id, outcome, time_control, created_at, updated_at)
        VALUES ('pair',${matchId},'alice','bob','ongoing','5+0','2026-12-01','2026-12-01')`);
      const identity = matchId ?? 'pair';
      await acceptGameMatch(
        tx,
        {
          matchId: identity,
          participants: ['alice', 'bob'].map((ownerId) => ({
            id: ownerId,
            ownerId,
            joinedAtMs: ports.nowMs,
            data: { 'chess/time-control': '5+0' },
            metadata: null,
          })),
        },
        { ...ports, tieBreak: () => true },
        rules
      );
      expect(
        statements.some((statement) =>
          statement.includes('INSERT INTO chess_multiplayer_games')
        )
      ).toBe(false);
      const games = (actor: string) =>
        db.query(Sql.retype<Record<string, unknown>>(ownGamesSql(actor)));
      const rows = await games('alice');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: 'pair', match_id: identity });
      expect(await games('eve')).toHaveLength(0);
    } finally {
      await db.disconnect();
    }
  }
);

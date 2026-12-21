import { expect, test } from 'bun:test';
import { findNewOpponentMutation } from '@libs/game-matchmaking-shared-ts/find-new-opponent-mutation';
import { playMultiplayerMoveMutation } from '@libs/game-matchmaking-shared-ts/play-multiplayer-move-mutation';
import { stopFindingOpponentMutation } from '@libs/game-matchmaking-shared-ts/stop-finding-opponent-mutation';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { countingRules } from './counting-rules';

const TEST_GAMES = createTurnGames([
  {
    rules: countingRules('clockless'),
    capabilities: {
      matchmaking: {
        namespace: 'clockless/',
        notice: {
          side: (side: string) => side,
          ending: () => undefined,
          timeoutDraw: () => 'drawn on time',
        },
      },
      history: { record: () => '' },
    },
  },
]);

function fixtureRows(text: string): Record<string, unknown>[] {
  if (text.includes('FROM spaces')) {
    return [
      {
        host_id: 'alice',
        host_member_id: 'alice',
        host_account_id: 'alice',
      },
    ];
  }
  if (text.includes('FROM chess_multiplayer_games')) {
    return [
      {
        id: 'game-1',
        white_id: 'alice',
        black_id: 'bob',
        red_id: null,
        blue_id: null,
        time_control: 'clockless/play',
        outcome: 'white_won',
        fen: 'start',
        revision: 1,
      },
    ];
  }
  if (text.includes('FROM chess_opponent_searches')) {
    return text.includes('search_id =') ? [{ id: 'search-1' }] : [];
  }
  return [];
}

function isRowObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function isRowRecords<T extends Record<string, unknown>>(
  rows: readonly unknown[]
): rows is T[] {
  return rows.every(isRowObject);
}

function createRecordingTx(): {
  readonly tx: MutationDb;
  readonly statements: string[];
  readonly waveCount: () => number;
} {
  const statements: string[] = [];
  let inFlight = 0;
  let waves = 0;
  const query = async <T extends Record<string, unknown>>(
    statement: Sql<T>
  ): Promise<T[]> => {
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    try {
      await Promise.resolve();
      await Promise.resolve();
      const text = statement.sql.trim();
      statements.push(text);
      const rows: unknown[] = fixtureRows(text);
      if (!isRowRecords<T>(rows)) throw new TypeError('fake rows');
      return rows;
    } finally {
      inFlight -= 1;
    }
  };
  return {
    statements,
    waveCount: () => waves,
    tx: {
      query,
      run: (statement) =>
        new Promise((resolve) => {
          statements.push(statement.sql.trim());
          resolve({ changes: 0, lastInsertRowid: 0 });
        }),
    },
  };
}

test('a client-side multiplayer move checks access and participant in a single pipelined read wave', async () => {
  const { tx, statements, waveCount } = createRecordingTx();
  await playMultiplayerMoveMutation.run(
    {
      tx,
      env: {
        actorId: 'alice',
        accountId: 'alice',
        deviceId: 'dev-1',
        isAnon: false,
        now: () => new Date('2026-12-08T12:00:00.000Z'),
        createId: () => 'id-1',
      },
    },
    {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'req-1',
      revision: 0,
      uci: 'e2e4',
    }
  );

  expect(waveCount()).toBe(1);
  expect(
    statements.filter((text) => text.includes('FROM client_config'))
  ).toHaveLength(1);
  expect(
    statements.filter((text) => text.includes('FROM billing_subscriptions'))
  ).toHaveLength(1);
});

test('client-side stopFindingOpponent and findNewOpponent each complete their checks in a single pipelined read wave', async () => {
  const stop = createRecordingTx();
  await stopFindingOpponentMutation.run(
    {
      tx: stop.tx,
      env: {
        actorId: 'alice',
        accountId: 'alice',
        deviceId: 'dev-1',
        isAnon: false,
        now: () => new Date('2026-12-19T12:00:00.000Z'),
        createId: () => 'id-1',
      },
    },
    {
      requestId: 'req-stop',
      searchId: 'search-1',
    }
  );
  expect(stop.waveCount()).toBe(1);

  const rematchSearch = createRecordingTx();
  await findNewOpponentMutation.run(
    {
      tx: rematchSearch.tx,
      env: {
        actorId: 'alice',
        accountId: 'alice',
        deviceId: 'dev-1',
        isAnon: false,
        now: () => new Date('2026-12-19T12:00:00.000Z'),
        createId: () => 'id-2',
        turnGames: TEST_GAMES,
      },
    },
    {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'req-new',
    }
  );
  expect(rematchSearch.waveCount()).toBe(1);
});

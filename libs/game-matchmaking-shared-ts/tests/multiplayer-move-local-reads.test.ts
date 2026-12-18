import { expect, test } from 'bun:test';
import { playMultiplayerMoveMutation } from '@libs/game-matchmaking-shared-ts/play-multiplayer-move-mutation';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';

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
        white_id: 'alice',
        black_id: 'bob',
        red_id: null,
        blue_id: null,
      },
    ];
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
      run: async (statement) => {
        statements.push(statement.sql.trim());
        return { changes: 0, lastInsertRowid: 0 };
      },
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

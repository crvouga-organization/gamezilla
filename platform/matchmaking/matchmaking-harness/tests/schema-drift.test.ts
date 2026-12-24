import { Database } from 'bun:sqlite';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  exampleAppSchema,
  RatingAttr,
  ratingWithin,
} from '@platform/matchmaking-harness/attrs';
import { registerTestCrashHandler } from '@platform/matchmaking-harness/crash-handler';
import { MatchmakingSchemaDriftError } from '@platform/matchmaking-shared/errors';
import type { MatchmakingSchema } from '@platform/matchmaking-shared/schema';
import { MatchmakingImplSql } from '@platform/matchmaking-sql-server/matchmaking';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';

async function bootExampleApp(
  sqlClient: SqlClient,
  schema: MatchmakingSchema
): Promise<MatchmakingImplSql> {
  const adapters = createHarnessAdapters({ seed: 1 });
  const mm = new MatchmakingImplSql({
    sqlClient,
    schema,
    tuning: { now: adapters.clock.now, createId: adapters.createId },
  });
  await mm.ready();
  return mm;
}

async function refusesConflictingSchema(): Promise<void> {
  const db = new Database(':memory:');
  const sqlClient = new SqlClientImplBunSqlite(db);
  try {
    const original = await bootExampleApp(
      sqlClient,
      exampleAppSchema({ partitionBy: 'region' })
    );
    const result = await original.join({
      ownerId: 'alice',
      requestId: 'begin-1',
      data: { ...RatingAttr(1500) },
      formulas: [ratingWithin(50)],
    });
    await expect(
      bootExampleApp(sqlClient, exampleAppSchema({ partitionBy: 'mode' }))
    ).rejects.toBeInstanceOf(MatchmakingSchemaDriftError);
    expect(
      (
        await original.status(
          'alice',
          present(result.participantId, 'result.participantId')
        )
      )?.status
    ).toBe('waiting');
  } finally {
    db.close(false);
  }
}

async function joinThrowsAfterRemigrate(): Promise<void> {
  const db = new Database(':memory:');
  const sqlClient = new SqlClientImplBunSqlite(db);
  try {
    const byRegion = await bootExampleApp(
      sqlClient,
      exampleAppSchema({ partitionBy: 'region' })
    );
    await bootExampleApp(sqlClient, exampleAppSchema({ partitionBy: 'mode' }));
    const join = () =>
      byRegion.join({
        ownerId: 'alice',
        requestId: 'begin-1',
        data: { ...RatingAttr(1500) },
        formulas: [ratingWithin(50)],
      });
    await expect(join()).rejects.toBeInstanceOf(MatchmakingSchemaDriftError);
    await expect(join()).rejects.toBeInstanceOf(MatchmakingSchemaDriftError);
  } finally {
    db.close(false);
  }
}

describe('MatchmakingImplSql - schema drift', () => {
  let dispose: () => void;
  beforeAll(() => {
    dispose = registerTestCrashHandler();
  });
  afterAll(() => {
    dispose();
  });

  test('a conflicting schema refuses to replace accepted waiting state', () =>
    refusesConflictingSchema());

  test('join throws MatchmakingSchemaDriftError after remigrate with new schema', () =>
    joinThrowsAfterRemigrate());
});

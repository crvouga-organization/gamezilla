import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import type { SyncAppAuth } from '@platform/sync-engine-server/sync-app-auth';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import { openGamesDb, readQueryResponses } from './result-query-fixture';

const ALICE: SyncAppAuth = {
  actorId: 'alice',
  deviceId: 'phone',
  accountId: 'alice',
  isAnon: false,
};

const isNotBanned = async ({ db, env }: QueryCtx): Promise<boolean> => {
  const bans = await db.query(sql`SELECT id FROM bans`);
  return bans.every(({ id }) => id !== env.actorId);
};

const everyGame = async ({ db }: Pick<QueryCtx, 'db'>) => ({
  games: await db.query(sql`SELECT * FROM games ORDER BY id`),
});

const howManyGames = async ({ db }: Pick<QueryCtx, 'db'>) =>
  (await db.query(sql`SELECT id FROM games`)).length;

const resultOf = (name: string) =>
  defineQuery({ name, result: z.number(), sources: ['games'] });

const COUNTED = resultOf('counted');
const COUNTED_IN_ONE_STATEMENT = resultOf('countedInOneStatement');

const QUESTIONS = [
  defineQuery({ name: 'listed', authorize: isNotBanned, run: everyGame }),
  defineQuery({
    name: 'listedTogether',
    params: z.object({}),
    authorize: isNotBanned,
    run: everyGame,
    runMany: async (ctx, asked) => {
      const answer = await everyGame(ctx);
      return asked.map(() => answer);
    },
  }),
  defineQuery({
    name: 'listedUntilSomethingChanges',
    changesWith: 'owner',
    authorize: isNotBanned,
    run: everyGame,
  }),
  COUNTED,
  COUNTED_IN_ONE_STATEMENT,
];

type Trouble = { isBanUnreadable: boolean };

function givingUp(db: SqlClient, trouble: Trouble): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: async (statement) => {
      if (trouble.isBanUnreadable && statement.sql.includes('FROM bans'))
        throw new Error('canceling statement due to statement timeout');
      return db.query(statement);
    },
    run: (statement) => db.run(statement),
    prepare: (statement) => db.prepare(statement),
    transaction: (work, mode) => db.transaction(work, mode),
  };
}

async function openServer(authHint: SyncAppAuth | undefined) {
  const stored = await openGamesDb();
  await reconcileSqliteSchema(stored, syncEngineServerSchema);
  await stored.run(sql`INSERT INTO games (id) VALUES (${'chess-1'})`);
  const trouble: Trouble = { isBanUnreadable: false };
  const db = givingUp(stored, trouble);
  const app = createSyncApp({
    resolveAuth: async () => ALICE,
    resolveAuthHint: () => authHint,
    getSql: () => db,
    queries: queryRegistry(QUESTIONS),
    queryRunners: resultRunnerRegistry([
      implementQuery(COUNTED, { authorize: isNotBanned, run: howManyGames }),
      implementQuery(COUNTED_IN_ONE_STATEMENT, {
        singleStatement: true,
        authorize: isNotBanned,
        run: howManyGames,
      }),
    ]),
    mutations: mutationRegistry([]),
    now: () => Date.UTC(2026, 0, 1),
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
  app.onError((_, context) => context.json({ error: 'failed' }, 500));
  const ask = (name: string, proof: Readonly<Record<string, unknown>> = {}) =>
    app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name, params: {}, ...proof }] }),
    });
  return { stored, trouble, ask };
}

async function answerTo(response: Response) {
  expect(response.status).toBe(200);
  const [answer] = await readQueryResponses(response);
  return answer;
}

const PROOF = z.object({
  hash: z.string(),
  stamp: z.string().optional(),
});

async function proofIn(response: Response) {
  const { hash, stamp } = PROOF.parse(await answerTo(response));
  return { lastHash: hash, ...(stamp === undefined ? {} : { stamp }) };
}

// regression: a-failed-permission-check-was-taken-for-a-refusal
for (const { name } of QUESTIONS)
  for (const authHint of [undefined, ALICE])
    test(`${name} stays open when the server cannot find out whether somebody may see it, ${authHint === undefined ? 'after' : 'while'} it finds out who asks`, async () => {
      const { stored, trouble, ask } = await openServer(authHint);
      const proof = await proofIn(await ask(name, { stamp: '' }));

      trouble.isBanUnreadable = true;
      expect((await ask(name)).status).toBe(500);
      expect((await ask(name, proof)).status).toBe(500);

      trouble.isBanUnreadable = false;
      expect(await answerTo(await ask(name, proof))).toMatchObject({
        status: 'not_modified',
      });

      await stored.run(sql`INSERT INTO bans (id) VALUES (${ALICE.actorId})`);
      expect(await answerTo(await ask(name))).toEqual({ status: 'denied' });
      expect(await answerTo(await ask(name, proof))).toEqual({
        status: 'denied',
      });
    });

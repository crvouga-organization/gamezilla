import { expect, test } from 'bun:test';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { answerForEveryone } from '@platform/sync-engine-server/answer-for-everyone';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import * as z from 'zod';

const NOW = Date.UTC(2026, 11, 1);
const now = () => new Date(NOW);

const catalogue = defineQuery({
  hydrates: ['items'],
  name: 'catalogue',
  limit: 3,
  params: z.object({ size: z.number().int().default(2) }).strict(),
  async run(_ctx, { size }) {
    return {
      items: Array.from({ length: size }, (_, index) => ({
        id: `item-${index}`,
        added_at: new Date(NOW),
      })),
    };
  },
});

const mine = defineQuery({
  hydrates: ['items'],
  name: 'mine',
  params: z.object({}).strict(),
  async run({ env }) {
    return { items: [{ id: env.actorId }] };
  },
});

const thisDevice = defineQuery({
  hydrates: ['items'],
  name: 'thisDevice',
  params: z.object({}).strict(),
  async run({ env }) {
    return { items: [{ id: String(env.deviceId) }] };
  },
});

const registry = { catalogue, mine, thisDevice };

async function openDatabase() {
  const db = SqlClientImplEmulatesSqlite.open();
  await sqlite(syncEngineServerSchema, db).reconcile();
  return db;
}

test('an answer for everyone is the answer a person gets', async () => {
  const db = await openDatabase();
  const asked = async (size: number) => {
    const question = { name: 'catalogue', params: { size } };
    const person = await runQuery(
      {
        db,
        registry,
        auth: {
          actorId: 'ann',
          deviceId: 'phone',
          accountId: 'ann',
          isAnon: false,
          now,
        },
        nextCheckpoint: () => '7',
      },
      question
    );
    const everyone = await answerForEveryone({ db, registry, now }, question);
    expect(person).toMatchObject({ status: 'ok', ...everyone });
    return everyone;
  };

  expect((await asked(2)).tables['items']).toHaveLength(2);
  expect((await asked(9)).tables['items']).toHaveLength(3);
  expect((await asked(1)).hash).not.toBe((await asked(2)).hash);
});

test('a question about one person or device has no answer for everyone', async () => {
  const db = await openDatabase();
  for (const name of ['mine', 'thisDevice'])
    await expect(
      answerForEveryone({ db, registry, now }, { name, params: {} })
    ).rejects.toThrow('cannot depend on who asks');
});

test('a question the app cannot ask is refused', async () => {
  const db = await openDatabase();
  const ask = (name: string, params: Readonly<Record<string, unknown>>) =>
    answerForEveryone({ db, registry, now }, { name, params });

  await expect(ask('unknown', {})).rejects.toThrow('only a list of rows');
  await expect(ask('catalogue', { size: 'big' })).rejects.toThrow(
    'the question is not valid'
  );
});

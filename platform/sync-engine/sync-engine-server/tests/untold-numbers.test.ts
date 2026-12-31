import { expect, test } from 'bun:test';
import { sqlite } from '@platform/db-schema-sqlite-shared/driver';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { Sql } from '@platform/sql-shared/sql';
import { UntoldNumbers } from '@platform/sync-engine-server/allocate-topic-push-seq';
import {
  notifyChannels,
  publishPushMessages,
  tellUntoldNumbers,
} from '@platform/sync-engine-server/notify-channels';
import { numberedTransaction } from '@platform/sync-engine-server/numbered-transaction';
import { changesTo } from '@platform/sync-engine-shared/owner-changes';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';

const EVERYBODY: readonly Topic[] = ['user:alice', 'user:bob'];
const CUT = 'Connection terminated unexpectedly';

type Trouble =
  | 'none'
  | 'the commit has no answer'
  | 'the transaction is rolled back'
  | 'the number has no answer'
  | 'a conflict'
  | 'nobody can be told';

const conflict = (): Error =>
  Object.assign(new Error('could not serialize access'), { code: '40001' });

const forwarding = (client: SqlClient): SqlClient => ({
  connect: () => client.connect(),
  disconnect: () => client.disconnect(),
  query: (statement) => client.query(statement),
  run: (statement) => client.run(statement),
  prepare: (statement) => client.prepare(statement),
  transaction: (work, mode) => client.transaction(work, mode),
});

const troubledTransaction = (
  tx: SqlClient,
  trouble: () => Trouble
): SqlClient => ({
  ...forwarding(tx),
  query: async <T extends Record<string, unknown>>(statement: Sql<T>) => {
    if (trouble() === 'a conflict') throw conflict();
    const rows = await tx.query(statement);
    if (trouble() === 'the number has no answer') throw new Error(CUT);
    return rows;
  },
});

function answering(client: SqlClient, trouble: () => Trouble): SqlClient {
  return {
    ...forwarding(client),
    transaction: async (work, mode) => {
      const result = await client.transaction(async (tx) => {
        const done = await work(troubledTransaction(tx, trouble));
        if (trouble() === 'the transaction is rolled back')
          throw new Error('value too long');
        return done;
      }, mode);
      if (trouble() === 'the commit has no answer') throw new Error(CUT);
      return result;
    },
  };
}

function lineTo(heard: string[], isCut: () => boolean): PubSub {
  return {
    publish: async (topic, data) => {
      if (isCut()) throw new Error('Network connection lost.');
      heard.push(`${topic} ${String(Object(data).pushSeq)}`);
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

async function openServer() {
  const database = SqlClientImplEmulatesSqlite.open();
  await sqlite(syncEngineServerSchema, database).reconcile();
  const heard: string[] = [];
  const reads: string[] = [];
  const now: { trouble: Trouble } = { trouble: 'none' };
  const pubsub = lineTo(heard, () => now.trouble === 'nobody can be told');
  const db = answering(database, () => now.trouble);
  const untold = new UntoldNumbers();
  const connection = (name: string, isCut: boolean): SqlClient => ({
    ...db,
    query: (statement) => {
      reads.push(name);
      return isCut ? Promise.reject(new Error(CUT)) : database.query(statement);
    },
    disconnect: async () => {
      reads.push(`${name} closed`);
    },
  });
  return {
    heard,
    reads,
    change: async (trouble: Trouble): Promise<boolean> => {
      now.trouble = trouble;
      const outcome = await Promise.allSettled([
        untold.during(async () => {
          const { numbers } = await numberedTransaction(
            db,
            async () => undefined,
            {
              now: () => 1_000,
              changed: () => changesTo(EVERYBODY, ['friends_friendships']),
            }
          );
          await publishPushMessages({ pubsub, pushSeqs: numbers });
        }),
      ]);
      now.trouble = 'none';
      return outcome[0].status === 'fulfilled';
    },
    tell: (topics: readonly Topic[], numbers: ReadonlyMap<Topic, string>) =>
      untold.during(() =>
        notifyChannels({ pubsub, sql: db, topics, numbers, now: () => 1_000 })
      ),
    end: (isCut = false) =>
      tellUntoldNumbers({
        untold,
        pubsub,
        db: connection('the same connection', isCut),
        openFreshSqlClient: async () => connection('a new connection', false),
      }),
  };
}

const heardOf = (number: number): readonly string[] =>
  EVERYBODY.map((topic) => `${topic} ${String(number)}`);

test.each([
  ['the commit has no answer', false],
  ['nobody can be told', true],
] as const)(
  'when %s, everybody hears of the change at the end of the request',
  async (trouble, isDone) => {
    const { change, end, heard, reads } = await openServer();
    expect(await change(trouble)).toBe(isDone);
    expect(heard).toEqual([]);
    await end();
    expect(heard).toEqual([...heardOf(1)]);
    expect(reads).toEqual(['the same connection']);
    await change('none');
    expect(heard).toEqual([...heardOf(1), ...heardOf(2)]);
  }
);

test('a connection that was cut is replaced to find out what was saved', async () => {
  const { change, end, heard, reads } = await openServer();
  await change('the commit has no answer');
  await end(true);
  expect(heard).toEqual([...heardOf(1)]);
  expect(reads).toEqual([
    'the same connection',
    'a new connection',
    'a new connection closed',
  ]);
});

test('an older number that arrives late does not count for the newer one', async () => {
  const { change, end, heard, tell } = await openServer();
  await change('nobody can be told');
  await change('nobody can be told');
  await tell(EVERYBODY, new Map(EVERYBODY.map((topic) => [topic, '1'])));
  expect(heard).toEqual([...heardOf(1)]);
  await end();
  expect(heard).toEqual([...heardOf(1), ...heardOf(2)]);
});

test('nobody hears of a change that was rolled back', async () => {
  const { change, end, heard } = await openServer();
  await change('the transaction is rolled back');
  await end();
  expect(heard).toEqual([]);
  await change('none');
  await change('the transaction is rolled back');
  await end();
  expect(heard).toEqual([...heardOf(1)]);
});

test('a number that never came back is told as it is stored', async () => {
  const { change, end, heard } = await openServer();
  await change('none');
  expect(await change('the number has no answer')).toBe(false);
  await end();
  expect(heard).toEqual([...heardOf(1), ...heardOf(1)]);
});

test('a change that everybody heard of costs no further question', async () => {
  const { change, end, heard, reads } = await openServer();
  await change('none');
  await change('a conflict');
  await change('none');
  await end();
  expect(heard).toEqual([...heardOf(1), ...heardOf(2)]);
  expect(reads).toEqual([]);
});

test('an action that changes nothing the second time still tells the people it names where things stand', async () => {
  const { change, heard, tell } = await openServer();
  await change('none');
  await change('none');
  heard.splice(0);
  await tell(['user:alice', 'user:bob', 'user:carol'], new Map());
  expect(heard).toEqual([...heardOf(2)]);
  heard.splice(0);
  await tell(['user:alice', 'user:bob'], new Map([['user:alice', '3']]));
  expect(heard).toEqual(['user:alice 3', 'user:bob 2']);
});

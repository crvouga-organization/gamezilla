import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import type { Kv, KvRecord } from '@pkgs/kv-root-shared-ts/interface';
import type {
  PostgresSqlClient,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { KEY_VALUE_TARGET, keyValueTarget } from '../src/key-value-target';
import type { ShelfParts } from '../src/key-value-world';

type Transact = SqlClient['transaction'];

const everyStore = (
  changed: (kv: Kv, client: SqlClient) => Partial<Kv>
): ShelfParts => ({
  kvOf: (kv, client) => ({
    get: (key) => kv.get(key),
    put: (key, value) => kv.put(key, value),
    zap: (key) => kv.zap(key),
    tx: (body) => kv.tx(body),
    ...changed(kv, client),
  }),
});

const writesKeysOneByOne = everyStore((kv) => ({
  tx: async (body) => {
    const later: (() => Promise<void>)[] = [];
    const result = await body({
      get: (key) => kv.get(key),
      put: async (key, value) => {
        later.push(() => kv.put(key, value));
      },
      zap: async (key) => {
        later.push(() => kv.zap(key));
      },
      tx: (inner) => kv.tx(inner),
    });
    for (const write of later) await write();
    return result;
  },
}));

const keepsWhatWasGivenUp = everyStore((kv) => ({ tx: (body) => body(kv) }));

const remembered = new WeakMap<SqlClient, Map<string, KvRecord>>();

const remembersReads = everyStore((kv, client) => ({
  get: async (key) => {
    const known = remembered.get(client) ?? new Map<string, KvRecord>();
    remembered.set(client, known);
    const found = known.get(key) ?? (await kv.get(key));
    if (found !== null) known.set(key, found);
    return found;
  },
}));

const refusesARemovedKey = everyStore((kv, client) => ({
  put: async (key, value) => {
    const removed = await client.query(sql<{ key: string }>`
      SELECT key FROM kv WHERE key = ${key} AND deleted_at IS NOT NULL`);
    if (removed.length > 0) throw new Error(`${key} is still in the table`);
    await kv.put(key, value);
  },
}));

const withTransactions = (
  client: SqlClient,
  transaction: Transact
): SqlClient => ({
  connect: () => client.connect(),
  disconnect: () => client.disconnect(),
  query: (query) => client.query(query),
  run: (query) => client.run(query),
  prepare: (query) => client.prepare(query),
  transaction,
});

const isolatesTooLittle: ShelfParts = {
  connectionOf: (connection: PostgresSqlClient) => ({
    ...withTransactions(connection, (body) =>
      connection.transaction(body, 'read-committed')
    ),
    dbScope: connection.dbScope,
  }),
};

const staysStuckAfterAFailure: ShelfParts = {
  clientOf: (client) => {
    const line = { tail: Promise.resolve<unknown>(undefined) };
    return withTransactions(client, (body, mode) => {
      const next = line.tail.then(() => client.transaction(body, mode));
      line.tail = next;
      return next;
    });
  },
};

const defect = (
  name: string,
  breaks: string,
  parts: ShelfParts
): KnownDefect => ({
  name,
  breaks: `key-value.${breaks}`,
  faulty: keyValueTarget(`infrastructure/key-value@${name}`, parts),
  correct: KEY_VALUE_TARGET,
});

export const KEY_VALUE_DEFECTS: readonly KnownDefect[] = [
  defect(
    'writes-keys-one-by-one',
    'a-transaction-shows-all-its-keys',
    writesKeysOneByOne
  ),
  defect(
    'keeps-what-was-given-up',
    'a-refused-write-leaves-nothing',
    keepsWhatWasGivenUp
  ),
  defect('remembers-reads', 'a-key-holds-its-newest-value', remembersReads),
  defect('isolates-too-little', 'no-update-is-lost', isolatesTooLittle),
  defect(
    'refuses-a-removed-key',
    'callers-do-not-refuse-each-other',
    refusesARemovedKey
  ),
  defect(
    'stays-stuck-after-a-failure',
    'a-failure-blocks-nobody',
    staysStuckAfterAFailure
  ),
];

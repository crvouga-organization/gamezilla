import { describe, expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  type SqlClient,
  type SqlTransactionMode,
  schedulePipelinedCommit,
} from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { OWNER_ATTEMPTS } from '@platform/sql-client-sqlite-web-client/owner-answers';
import {
  createWebSqlClient,
  type WebSqlClientOptions,
} from '@platform/sql-client-sqlite-web-client/web-sql-client';
import {
  leaderLostError,
  type RpcOp,
  serializeError,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import sql from '@platform/sql-shared/sql';
import {
  type FakeBrowser,
  fakeOwnerRuntime,
  installFakeBrowser,
  outcomeOf,
  passTime,
  settle,
} from './fake-browser';

const NOTES = sql<{ note: string }>`SELECT note FROM notes ORDER BY rowid ASC`;

function openTab(
  { timers }: FakeBrowser,
  parts: Pick<
    WebSqlClientOptions,
    'createOwner' | 'createOwnerRuntime' | 'forceLeaderElection'
  >
) {
  return createWebSqlClient('app', {
    timers,
    logger: createNoopLogger(),
    wipeChannel: 'app-wipe',
    ...parts,
  });
}

async function openDisk() {
  const disk = SqlClientImplEmulatesSqlite.open();
  await disk.connect();
  await disk.run(sql`CREATE TABLE notes (note TEXT NOT NULL)`);
  return {
    notes: async () => (await disk.query(NOTES)).map(({ note }) => note),
    createOwner: () => ({
      open: () => Promise.resolve(disk),
      close: () => Promise.resolve(),
      release: () => undefined,
      resetStore: () => Promise.resolve(),
    }),
  };
}

const write = (db: Pick<SqlClient, 'run'>, note: string) =>
  db.run(sql`INSERT INTO notes (note) VALUES (${note})`);

function writeInTwoSteps(tab: SqlClient, mode?: SqlTransactionMode) {
  const { promise, resolve } = Promise.withResolvers<void>();
  const saved = outcomeOf(
    tab.transaction(async (tx) => {
      await write(tx, 'first half');
      await promise;
      await write(tx, 'second half');
      return 'saved';
    }, mode)
  );
  return { goOn: () => resolve(), saved };
}

// regression: closing-a-tab-loses-the-change-of-another
describe.each([
  ['shared workers', false],
  ['a leading tab', true],
])('in a browser with %s', (_kind, forceLeaderElection) => {
  test.each([undefined, 'foreground-local-write'] as const)(
    'a change (%s) is saved once although the tab that has the database closes halfway',
    async (mode) => {
      using browser = installFakeBrowser();
      const { notes, createOwner } = await openDisk();
      const closing = openTab(browser, { createOwner, forceLeaderElection });
      const open = openTab(browser, { createOwner, forceLeaderElection });
      await closing.connect();
      await open.connect();
      const { goOn, saved } = writeInTwoSteps(open, mode);
      await settle();
      await closing.disconnect();
      await settle();
      goOn();
      await passTime(browser, 1_000, 25);
      expect(saved.value).toBe('saved');
      expect(await notes()).toEqual(['first half', 'second half']);
    }
  );

  // regression: an-untouched-commit-failed-with-its-owner
  test.each([undefined, 'foreground-local-write'] as const)(
    'a change (%s) is saved once although that tab closes just before it is complete',
    async (mode) => {
      using browser = installFakeBrowser();
      const { notes, createOwner } = await openDisk();
      const closing = openTab(browser, { createOwner, forceLeaderElection });
      const open = openTab(browser, { createOwner, forceLeaderElection });
      await closing.connect();
      await open.connect();
      const saved = outcomeOf(
        open.transaction(async (tx) => {
          await write(tx, 'a note');
          void closing.disconnect();
          return 'saved';
        }, mode)
      );
      await passTime(browser, 1_000, 25);
      expect(saved.value).toBe('saved');
      expect(await notes()).toEqual(['a note']);
    }
  );
});

type Answers = Partial<Record<RpcOp, 'nothing' | 'owner lost'>>;

function scriptedTab(browser: FakeBrowser, answers: Answers) {
  const begun = { count: 0 };
  const tab = openTab(browser, {
    createOwnerRuntime: () =>
      fakeOwnerRuntime({
        handleRequest: ({ id, op }) => {
          if (op === 'beginTx') begun.count += 1;
          if (answers[op] === 'nothing') return new Promise(() => undefined);
          if (answers[op] === 'owner lost')
            return Promise.resolve({
              id,
              ok: false,
              error: serializeError(leaderLostError()),
            });
          const result = op === 'beginTx' ? { txId: 'tx_1' } : null;
          return Promise.resolve({ id, ok: true, result });
        },
      }),
  });
  return { tab, begun };
}

test.each([
  [undefined, 0],
  ['foreground-local-write', 0],
  ['read-only-snapshot', 1],
] as const)(
  'a transaction (%s) that was already asked to save runs again %i times',
  async (mode, again) => {
    using browser = installFakeBrowser();
    const closing = scriptedTab(browser, { commitTx: 'nothing' });
    const open = scriptedTab(browser, {});
    await closing.tab.connect();
    await open.tab.connect();
    const saved = outcomeOf(
      open.tab.transaction(async (tx) => {
        schedulePipelinedCommit(tx);
        return 'answered';
      }, mode)
    );
    await settle();
    await closing.tab.disconnect();
    await passTime(browser, 1_000, 25);
    expect(open.begun.count).toBe(again);
    if (again === 1) expect(saved.value).toBe('answered');
    else expect(saved.value).toMatchObject({ code: 'E_LEADER_LOST' });
  }
);

test('a transaction gives up when one owner after another is lost', async () => {
  using browser = installFakeBrowser();
  const { tab, begun } = scriptedTab(browser, { beginTx: 'owner lost' });
  const saved = outcomeOf(tab.transaction(() => Promise.resolve('saved')));
  await passTime(browser, 1_000, 25);
  expect(saved.value).toMatchObject({ code: 'E_LEADER_LOST' });
  expect(begun.count).toBe(OWNER_ATTEMPTS);
});

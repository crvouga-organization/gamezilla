import { expect, mock, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createDatabaseTabs } from '@platform/sync-engine-harness/database-tabs';
import { SYNC_TARGET_ACTIONS } from '@platform/sync-engine-harness/device-actions';
import { createSerialSqlClient } from '@platform/sync-engine-harness/serial-sql';
import {
  SYNC,
  SYNC_TARGET,
  syncDefinition,
  syncSetup,
} from '@platform/sync-engine-harness/system';

type Note = { readonly body: string };

const SAVE = sql<Note>`INSERT INTO notes (body) VALUES ('saved')`;
const READ = sql<Note>`SELECT body FROM notes`;

async function openBrowser() {
  const { clock, timers } = createHarnessClock();
  const database = SqlClientImplBunSqlite.openMemory();
  await database.run(sql`CREATE TABLE notes (body TEXT NOT NULL)`);
  const tabs = createDatabaseTabs(timers);
  return {
    openTab: () => {
      const tab = tabs.open();
      const heard = mock(() => undefined);
      const stopListening = tab.onSavedByAnotherTab(heard);
      const db = tab.announcing(database);
      return { close: tab.close, db, stopListening, heard };
    },
    letNewsArrive: () => clock.advance(0),
  };
}

type Work = (db: SqlClient) => Promise<unknown>;

test.each<[string, Work]>([
  ['a statement', (db) => db.run(SAVE)],
  ['a prepared statement', (db) => db.prepare(SAVE).run()],
  ['a transaction', (db) => db.transaction((tx) => tx.run(SAVE))],
])('what a tab saves with %s is news to every other tab', async (_, save) => {
  const { openTab, letNewsArrive } = await openBrowser();
  const [author, second, third] = [openTab(), openTab(), openTab()];
  await save(author.db);
  expect(second.heard).toHaveBeenCalledTimes(0);
  letNewsArrive();
  expect(author.heard).toHaveBeenCalledTimes(0);
  expect(second.heard).toHaveBeenCalledTimes(1);
  expect(third.heard).toHaveBeenCalledTimes(1);
});

test.each<[string, Work]>([
  ['a question', (db) => db.query(READ)],
  ['a prepared question', (db) => db.prepare(READ).query()],
  [
    'a look at a snapshot',
    (db) => db.transaction((tx) => tx.query(READ), 'read-only-snapshot'),
  ],
  [
    'a look at a snapshot that waited for its turn',
    (db) =>
      createSerialSqlClient(db).transaction(
        (tx) => tx.query(READ),
        'read-only-snapshot'
      ),
  ],
  [
    'a statement that failed',
    (db) =>
      expect(
        db.run(sql`INSERT INTO notes (body) VALUES (NULL)`)
      ).rejects.toThrow('NOT NULL'),
  ],
  [
    'a transaction that was undone',
    (db) =>
      expect(
        db.transaction(async (tx) => {
          await tx.run(SAVE);
          throw new Error('undone');
        })
      ).rejects.toThrow('undone'),
  ],
])('%s is no news', async (_, work) => {
  const { openTab, letNewsArrive } = await openBrowser();
  const [author, second] = [openTab(), openTab()];
  await work(author.db);
  letNewsArrive();
  expect(second.heard).toHaveBeenCalledTimes(0);
});

test('a tab that closes while it saves still tells the others', async () => {
  const { openTab, letNewsArrive } = await openBrowser();
  const [author, second] = [openTab(), openTab()];
  const saving = author.db.run(SAVE);
  author.close();
  await saving;
  letNewsArrive();
  expect(second.heard).toHaveBeenCalledTimes(1);
});

test('a closed tab hears nothing, not even news that was on its way', async () => {
  const { openTab, letNewsArrive } = await openBrowser();
  const [author, closed, other] = [openTab(), openTab(), openTab()];
  await author.db.run(SAVE);
  closed.close();
  letNewsArrive();
  await author.db.run(SAVE);
  letNewsArrive();
  expect(closed.heard).toHaveBeenCalledTimes(0);
  expect(other.heard).toHaveBeenCalledTimes(2);
});

test('a tab that stopped listening hears nothing', async () => {
  const { openTab, letNewsArrive } = await openBrowser();
  const [author, second] = [openTab(), openTab()];
  second.stopListening();
  await author.db.run(SAVE);
  letNewsArrive();
  expect(second.heard).toHaveBeenCalledTimes(0);
});

test('an urgent save does not overtake what the tab asked before', async () => {
  const { openTab } = await openBrowser();
  const { db } = openTab();
  const answered: string[] = [];
  const noting = async (name: string, work: Promise<unknown>) => {
    await work;
    answered.push(name);
  };
  await Promise.all([
    noting('question', db.query(READ)),
    noting('prepared question', db.prepare(READ).query()),
    noting(
      'save',
      db.transaction((tx) => tx.run(SAVE), 'foreground-local-write')
    ),
  ]);
  expect(answered).toEqual(['question', 'prepared question', 'save']);
});

test('news covers everything saved before it arrives', async () => {
  const { openTab, letNewsArrive } = await openBrowser();
  const [author, second] = [openTab(), openTab()];
  await author.db.run(SAVE);
  await author.db.run(SAVE);
  letNewsArrive();
  expect(second.heard).toHaveBeenCalledTimes(1);
  await author.db.run(SAVE);
  letNewsArrive();
  expect(second.heard).toHaveBeenCalledTimes(2);
});

test('neither a check by the harness nor damaged storage is news', async () => {
  const heard = mock(() => undefined);
  const observed = systemTarget({
    ...SYNC,
    settle: async ({ surface }) => {
      const { clients, runtime } = surface;
      const tab = present(clients.get('c0'), 'the device').dbBundle.tabs.open();
      tab.onSavedByAnotherTab(heard);
      expect(await runtime.kit.checkInvariants()).toBeNull();
      await surface.tamperLocalStorage('c0', 'corruptLastHash');
      expect(runtime.kernel.faults.lastDamage?.device).toBe('c0');
      await surface.advance(0);
      expect(heard).toHaveBeenCalledTimes(0);
    },
  });
  const outcome = await replayScenario(
    observed,
    {
      ...syncSetup(),
      target: observed.id,
      input: { clientCount: 1, atAppPace: false },
      steps: [],
    },
    null
  );
  expect(outcome.failure).toBeNull();
});

const refusedInAnotherTab = (target: typeof SYNC_TARGET) =>
  replayScenario(
    target,
    {
      ...syncSetup(),
      target: target.id,
      input: { clientCount: 1, atAppPace: false },
      steps: [
        { action: 'addPeerEngine', args: ['c2', 'c0'] },
        { action: 'disconnect', args: ['c0'] },
        {
          action: 'domain',
          args: [
            {
              clientId: 'c2',
              mutation: 'createSpace',
              args: { id: 's2', title: '' },
            },
          ],
        },
        { action: 'write', args: [{ by: 'c0', note: 0, refused: true }] },
      ],
    },
    null
  );

test('a change the server refused leaves the tab that did not make it, too', async () => {
  const outcome = await refusedInAnotherTab(SYNC_TARGET);
  expect(outcome.failure).toBeNull();
  expect(outcome.commands.applied).toBe(4);
});

test('a tab that ignores what another tab saved is reported', async () => {
  const withDeafTabs = syncDefinition('services/sync-with-deaf-tabs', {
    actions: SYNC_TARGET_ACTIONS.map((action) =>
      action.name === 'addPeerEngine'
        ? {
            ...action,
            act: async (world, ...args) => {
              for (const { dbBundle } of world.clients.values()) {
                const { tabs } = dbBundle;
                const open = () => ({
                  ...tabs.open(),
                  onSavedByAnotherTab: () => () => undefined,
                });
                Object.assign(dbBundle, { tabs: { open } });
              }
              await action.act(world, ...args);
            },
          }
        : action
    ),
  });
  const outcome = await refusedInAnotherTab(systemTarget(withDeafTabs));
  expect(outcome.failure?.invariant).toBe('sync.devices-recover-by-themselves');
});

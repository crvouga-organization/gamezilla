import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { queryProjector } from '@platform/sql-client-shared/interface';
import {
  createOwnerPause,
  createOwnerReader,
  OWNER_ATTEMPTS,
} from '@platform/sql-client-sqlite-web-client/owner-answers';
import { createWebSqlClient } from '@platform/sql-client-sqlite-web-client/web-sql-client';
import { leaderLostError } from '@platform/sql-client-sqlite-web-shared/rpc';
import sql from '@platform/sql-shared/sql';
import {
  type FakeBrowser,
  fakeOwnerRuntime,
  installFakeBrowser,
  outcomeOf,
  passTime,
  settle,
} from './fake-browser';

const ROWS = [{ note: 'saved' }];
const never = () => new Promise<typeof ROWS>(() => undefined);

function openTab({ timers }: FakeBrowser, answer: () => Promise<typeof ROWS>) {
  return createWebSqlClient('app', {
    timers,
    logger: createNoopLogger(),
    wipeChannel: 'app-wipe',
    createOwnerRuntime: () =>
      fakeOwnerRuntime({
        handleRequest: async ({ id }) => ({
          id,
          ok: true,
          result: await answer(),
        }),
      }),
  });
}

// regression: closed-tab-fills-the-console-of-the-others
test('a read that waits for a tab that closes is answered by the tab that takes over', async () => {
  using browser = installFakeBrowser();
  const closing = openTab(browser, never);
  const open = openTab(browser, () => Promise.resolve(ROWS));
  await closing.connect();
  await open.connect();
  const list = outcomeOf(
    open.query(sql<Record<string, unknown>>`SELECT note FROM notes`)
  );
  const view = outcomeOf(
    queryProjector(open)?.read({
      sql: 'SELECT note FROM notes',
      values: [],
      projection: { kind: 'watch', base: null, version: 'v1' },
    }) ?? Promise.resolve('no view')
  );
  await settle();
  expect([list.value, view.value]).toEqual(['unanswered', 'unanswered']);
  await closing.disconnect();
  await settle();
  expect([list.value, view.value]).toEqual([ROWS, ROWS]);
});

test('a read gives up when one owner after another is lost, and at once for any other reason', async () => {
  using browser = installFakeBrowser();
  const askOwner = createOwnerReader(createOwnerPause(browser.timers));
  let asked = 0;
  const failing = (error: Error) => () => {
    asked += 1;
    return Promise.reject(error);
  };
  const lost = leaderLostError();
  const patient = outcomeOf(askOwner(failing(lost)));
  await settle();
  expect(asked).toBe(2);
  await passTime(browser, 1_000, 25);
  expect(patient.value).toBe(lost);
  expect(asked).toBe(OWNER_ATTEMPTS);
  asked = 0;
  const broken = new Error('disk I/O error');
  await expect(askOwner(failing(broken))).rejects.toBe(broken);
  expect(asked).toBe(1);
});

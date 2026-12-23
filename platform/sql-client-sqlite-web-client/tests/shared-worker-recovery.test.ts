import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { OwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import { createSharedWorkerTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import type { FakeBrowser } from './fake-browser';
import {
  fakeOwnerRuntime,
  installFakeBrowser,
  outcomeOf,
  passTime,
  settle,
} from './fake-browser';

const FIRST_BROKER = 'sql-db-host-v1';
const LOOK = { sql: 'SELECT 1', values: [] };

function openPage({ timers }: FakeBrowser, parts: Partial<OwnerRuntime> = {}) {
  const seen = { losses: 0, changes: 0, released: 0 };
  const page = createSharedWorkerTransport({
    dbName: 'app',
    logger: createNoopLogger(),
    timers,
    workerUrl: '/db-host-shared-worker.js',
    createOwnerRuntimeFn: () =>
      fakeOwnerRuntime({
        release: () => {
          seen.released += 1;
        },
        ...parts,
      }),
    onLost: () => {
      seen.losses += 1;
    },
  });
  page.onChanged(() => {
    seen.changes += 1;
  });
  return { page, seen };
}

test('pages notice that their shared worker ended and meet again in a new one', async () => {
  using browser = installFakeBrowser();
  const pages = [openPage(browser), openPage(browser)] as const;
  for (const { page } of pages) await page.connect();
  browser.silent.add(FIRST_BROKER);
  await passTime(browser, 20_000);
  expect(pages.map(({ seen }) => seen.losses)).toEqual([1, 1]);
  expect(pages[0].seen.released).toBe(1);

  const again = pages.map(({ page }) => outcomeOf(page.connect()));
  await passTime(browser, 20_000);
  expect(again.map(({ value }) => value)).toEqual(
    expect.arrayContaining([{ role: 'owner' }, { role: 'proxy' }])
  );
});

test('pages of a busy shared worker follow a new page to its replacement', async () => {
  using browser = installFakeBrowser();
  const before = openPage(browser);
  await before.page.connect();
  browser.silent.add(FIRST_BROKER);
  const after = openPage(browser);
  const joined = outcomeOf(after.page.connect());
  await passTime(browser, 9_000);
  expect(joined.value).toEqual({ role: 'owner' });
  browser.silent.delete(FIRST_BROKER);

  await passTime(browser, 5_000);
  expect(before.seen).toMatchObject({ losses: 1, released: 1 });
  expect(await before.page.connect()).toEqual({ role: 'proxy' });
});

test('a page that could not open the file at its takeover still answers the others', async () => {
  using browser = installFakeBrowser();
  const owner = openPage(browser);
  const heir = openPage(browser, {
    open: () => Promise.reject(new Error('the script did not load')),
  });
  const other = openPage(browser);
  for (const { page } of [owner, heir, other]) await page.connect();
  owner.page.leaveOnUnload();
  await settle();
  expect(heir.page.isOwner()).toBe(true);

  const answer = outcomeOf(other.page.request('query', LOOK));
  await settle();
  expect(answer.value).toBeNull();
});

test('a page that is left during its own save tells the others to look again', async () => {
  using browser = installFakeBrowser();
  const owner = openPage(browser, {
    handleRequest: () => new Promise(() => undefined),
  });
  const other = openPage(browser);
  for (const { page } of [owner, other]) await page.connect();
  void owner.page.request('run', LOOK);
  await settle();
  expect(other.seen.changes).toBe(0);
  owner.page.leaveOnUnload();
  await settle();
  expect(other.seen.changes).toBe(1);
});

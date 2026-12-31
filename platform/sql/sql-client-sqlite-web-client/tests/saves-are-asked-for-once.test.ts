import { expect, test } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type {
  RunResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { createWebSqlClient } from '@platform/sql-client-sqlite-web-client/web-sql-client';
import { isLeaderLostError } from '@platform/sql-client-sqlite-web-shared/rpc';
import sql from '@platform/sql-shared/sql';
import {
  type FakeBrowser,
  fakeOwnerRuntime,
  installFakeBrowser,
  outcomeOf,
  passTime,
  settle,
} from './fake-browser';

const SAVED = { changes: 1, lastInsertRowid: 1 };
const INSERT = sql<{ note: string }>`INSERT INTO notes (note) VALUES (${'a'})`;

function openTab({ timers }: FakeBrowser, answer: () => Promise<RunResult>) {
  const asked: string[] = [];
  const client = createWebSqlClient('app', {
    timers,
    logger: createNoopLogger(),
    wipeChannel: 'app-wipe',
    createOwnerRuntime: () =>
      fakeOwnerRuntime({
        handleRequest: async ({ id, op }, begin) => {
          asked.push(op);
          begin?.();
          return { id, ok: true, result: await answer() };
        },
      }),
  });
  return { client, asked };
}

const SAVES: readonly [string, (client: SqlClient) => Promise<unknown>][] = [
  ['save', (client) => client.run(INSERT)],
  ['prepared save', (client) => client.prepare(INSERT).run(['a'])],
];

test.each(SAVES)(
  'a %s whose owner closed before it answered fails and is not asked for again, because it may have taken effect',
  async (_name, save) => {
    using browser = installFakeBrowser();
    const closing = openTab(browser, () => new Promise(() => undefined));
    const open = openTab(browser, () => Promise.resolve(SAVED));
    await closing.client.connect();
    await open.client.connect();
    const lost = outcomeOf(save(open.client));
    await settle();
    expect(closing.asked).toEqual(['run']);
    expect(lost.value).toBe('unanswered');
    await closing.client.disconnect();
    await passTime(browser, 1_000, 25);
    expect(isLeaderLostError(lost.value)).toBe(true);
    expect(open.asked).toEqual([]);
    expect(await save(open.client)).toEqual(SAVED);
    expect(open.asked).toEqual(['run']);
  }
);

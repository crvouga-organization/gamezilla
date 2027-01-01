import { expect, test } from 'bun:test';
import { loadPage } from '@platform/browser-database-scenarios-harness/browser-page';
import { databasePrograms } from '@platform/browser-database-scenarios-harness/database-programs';
import { loseFirstTransactionReply } from '@platform/browser-database-scenarios-harness/lost-transaction-reply';
import { bundleProductScripts } from '@platform/browser-database-scenarios-harness/product-scripts';
import { openBrowser } from '@platform/browser-model-harness/browser';
import { timersOf } from '@platform/browser-model-harness/browser-globals';
import { MOBILE_WEBKIT } from '@platform/browser-model-harness/browser-kinds';
import { createSharedWorkers } from '@platform/browser-model-harness/browser-workers';
import sql from '@platform/sql-shared/sql';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import {
  STARTUP_AUTO_RELOAD_MS,
  STARTUP_SLOW_MS,
  watchStartupStall,
} from '@product/app-root-client/startup-stall';

function readSavedGame(page: ReturnType<typeof loadPage>, shell: HTMLElement) {
  return page.app.client
    .transaction((tx) =>
      tx.query(sql<{ revision: number }>`SELECT revision FROM games`)
    )
    .then((rows) => {
      shell.remove();
      return rows;
    });
}

test('a returning player reads their saved game before automatic reload after the first transaction reply disappears', async () => {
  const scripts = await bundleProductScripts();
  const session = await virtualTimeRuntime().open(1);
  const fault = loseFirstTransactionReply();
  const browser = openBrowser(session, {
    kind: MOBILE_WEBKIT,
    programs: databasePrograms(scripts),
    tampering: () => fault.tampering,
  });
  const sharedWorkers = createSharedWorkers(browser);
  const reloads: string[] = [];
  const open = (name: string) =>
    loadPage(
      { browser, sharedWorkers, scripts },
      { name, isHidden: false, reload: () => reloads.push(name) }
    );
  const shell = document.createElement('div');
  shell.dataset['startupShell'] = '';
  try {
    const owner = open('original');
    const seed = owner.app.client
      .run(sql`CREATE TABLE games (revision INTEGER NOT NULL)`)
      .then(() => owner.app.client.run(sql`INSERT INTO games VALUES (17)`));
    await session.advanceTime(1_000);
    await seed;
    const page = open('returning');
    document.body.append(shell);
    watchStartupStall({
      document,
      timers: timersOf(browser, page.thread),
      progress: { observe: () => () => undefined },
      reload: () => reloads.push('watchdog'),
      autoReloadAttempted: () => false,
      markAutoReloadAttempted: () => undefined,
      clearAutoReloadAttempted: () => undefined,
    });
    const ready = readSavedGame(page, shell);
    const outcome = Promise.allSettled([ready]);
    await session.advanceTime(STARTUP_SLOW_MS);
    expect(fault.replies()).toBe(1);
    expect(shell.classList.contains('startup-shell-slow')).toBe(true);
    await session.advanceTime(STARTUP_AUTO_RELOAD_MS - STARTUP_SLOW_MS);
    expect(await Promise.race([outcome, 'pending'])).toEqual([
      { status: 'fulfilled', value: [{ revision: 17 }] },
    ]);
    expect(fault.replies()).toBe(2);
    expect(shell.isConnected).toBe(false);
    expect(reloads).toEqual([]);
    expect(browser.problems).toEqual([]);
  } finally {
    shell.remove();
    await session.dispose();
  }
});

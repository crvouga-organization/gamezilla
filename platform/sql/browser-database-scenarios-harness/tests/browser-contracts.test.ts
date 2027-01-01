import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { Tampering } from '@platform/browser-model-harness/browser';
import {
  type BrowserKind,
  CHROMIUM,
  MOBILE_WEBKIT,
} from '@platform/browser-model-harness/browser-kinds';
import { openTab } from '@platform/browser-model-harness/tab-moves';
import sql from '@platform/sql-shared/sql';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { DATABASE, loadPage, type Page } from '../src/browser-page';
import type { World } from '../src/browser-world';
import { DATA_STARTS_AT, type Kept, keptRowsReader } from '../src/kept-rows';
import { loseFirstTransactionReply } from '../src/lost-transaction-reply';
import {
  bundleProductScripts,
  type ProductScripts,
} from '../src/product-scripts';
import { LETTERS_OF_A_REQUEST } from '../src/strikes';
import { startWorld } from '../src/targets';
import { partOf, whenever } from './tampered-messages';
import { watchWrites } from './watch-writes';

const scripts = await bundleProductScripts();
const table = sql`CREATE TABLE IF NOT EXISTS work (place INTEGER PRIMARY KEY, work INTEGER, part INTEGER, seen INTEGER)`;
const insert = (id: number) =>
  sql`INSERT INTO work (work, part) VALUES (${id}, 0)`;
const read = sql<{ work: number }>`SELECT work FROM work ORDER BY place`;

function poolFiles({ browser }: Pick<World, 'browser'>) {
  return browser.files.filesIn('sqlite-web', DATABASE, '.opaque');
}

function logBytes(world: Pick<World, 'browser'>): number {
  const path = new TextEncoder().encode(`/${DATABASE}.sqlite3-wal`);
  const log = poolFiles(world).find(({ bytes }) =>
    path.every((byte, at) => bytes[at] === byte)
  );
  return present(log, 'the write-ahead log').size - DATA_STARTS_AT;
}

function openPages(world: World) {
  const pages: Page[] = [];
  const reloads: string[] = [];
  const open = () => {
    const name = `page ${pages.length}`;
    const page = loadPage(
      { ...world, scripts },
      { name, isHidden: false, reload: () => reloads.push(name) }
    );
    expect(world.browser.channels.openedBy(page.thread)).toEqual([
      'local-database-wipe',
    ]);
    pages.push(page);
    return page.app.client;
  };
  return { pages, reloads, open };
}

async function database(
  hasSharedWorkers: boolean,
  tampering: Partial<Tampering> = {},
  kind: BrowserKind = CHROMIUM
) {
  const session = await virtualTimeRuntime().open(1);
  const world = startWorld(
    session,
    { scripts, tampering: () => tampering },
    {
      kind: { ...kind, hasSharedWorkers },
      tabs: 0,
    }
  );
  const { pages, reloads, open } = openPages(world);

  async function finish<T>(request: Promise<T>, ms = 1_000): Promise<T> {
    const answer = Promise.allSettled([request]);
    await session.advanceTime(ms);
    expect(await Promise.race([answer, 'pending'])).not.toBe('pending');
    return request;
  }

  async function expectRows(ids: readonly number[]) {
    const file = world.kept();
    expect(file.state).toBe('readable');
    expect(file.rows.map(({ work }) => work)).toEqual([...ids]);
    const snapshot = await finish(
      Promise.all(pages.map(({ app }) => app.client.query(read)))
    );
    for (const rows of snapshot)
      expect(rows.map(({ work }) => work)).toEqual([...ids]);
  }

  const owner = open();
  await finish(owner.run(table));
  const guest = open();
  await finish(guest.connect());
  expect(owner.isOwner()).toBe(true);
  expect(guest.isOwner()).toBe(false);
  return {
    owner,
    guest,
    open,
    pages,
    reloads,
    finish,
    expectRows,
    browser: world.browser,
    session,
    [Symbol.asyncDispose]: async () => {
      for (const { thread } of pages) thread.end();
      await session.dispose();
    },
  };
}

for (const transport of ['leader-election', 'shared-worker'] as const) {
  const shared = transport === 'shared-worker';

  test(`${transport} decides about the change of another tab with as many letters as the list of strikes counts`, async () => {
    await using db = await database(shared);
    const { count } = db.browser.letters;
    const before = count.decisions;
    await db.finish(
      db.guest.transaction(async (change) => {
        await change.run(insert(1));
      })
    );
    const { [`browser-database/${transport}` as const]: ofARequest } =
      LETTERS_OF_A_REQUEST;
    expect(count.decisions - before).toBe(2 * ofARequest);
  });

  test(`${transport} commits once even if the reply to the requesting tab is lost`, async () => {
    let lost = 0;
    const loseReply = whenever(
      (message) => lost === 0 && partOf(message, 'result')['changes'] === 1,
      () => {
        lost += 1;
        return [];
      }
    );
    await using db = await database(shared, {
      betweenTabs: loseReply,
      toTab: loseReply,
    });
    const answer = db.guest.run(insert(11));
    await expect(db.finish(answer, 120_000)).rejects.toThrow('timed out');
    expect(lost).toBe(1);
    await db.expectRows([11]);
  });

  test(`${transport} shows all acknowledged saves on every page and never restores them after reset or clearing`, async () => {
    await using db = await database(shared);
    const { owner, guest, finish, expectRows } = db;
    expect((await finish(owner.run(insert(1)))).changes).toBe(1);
    await expectRows([1]);
    expect((await finish(guest.run(insert(2)))).changes).toBe(1);
    await expectRows([1, 2]);
    await finish(guest.resetDatabase());
    await finish(guest.run(table));
    await expectRows([]);
    expect((await finish(owner.run(insert(3)))).changes).toBe(1);
    await expectRows([3]);

    const clearing = present(db.pages[0], 'page clearing storage');
    void clearing.app.clearLocalData();
    await db.session.advanceTime(10_000);
    expect(db.reloads).toEqual([clearing.thread.name]);
    expect(db.browser.files.filesIn()).toHaveLength(0);
    clearing.thread.end();
    db.pages.shift();
    const reopened = db.open();
    await finish(reopened.run(table));
    await expectRows([]);
    expect((await finish(reopened.run(insert(4)))).changes).toBe(1);
    await expectRows([4]);
  });

  test(`${transport} answers pending work within two minutes plus ten seconds per abandoned transaction, then every page and a new one save and read`, async () => {
    await using db = await database(shared);
    const { browser, session, owner, guest, finish, expectRows } = db;
    const worker = present([...browser.workers.keys()][0], 'database worker');
    worker.keepBusy(9_000);
    const giveUp = guest.transaction(async (tx) => {
      await tx.run(insert(9));
      throw new Error('abandoned');
    });
    const requests = [owner.query(read), guest.run(insert(1)), giveUp];
    const replies = Promise.allSettled(requests);
    await session.advanceTime(9_000);
    expect(await Promise.race([...requests, 'pending'])).toBe('pending');
    await session.advanceTime(120_000 + 10_000);
    expect(await Promise.race([replies, 'pending'])).toMatchObject([
      { status: 'fulfilled' },
      { status: 'fulfilled' },
      {
        status: 'rejected',
        reason: expect.objectContaining({ message: 'abandoned' }),
      },
    ]);
    await expectRows([1]);

    const fresh = db.open();
    const saved = [1];
    for (const client of [owner, guest, fresh]) {
      const id = saved.length + 1;
      expect((await finish(client.run(insert(id)))).changes).toBe(1);
      saved.push(id);
      await expectRows(saved);
    }
    expect(db.reloads).toEqual([]);
  });

  test(`${transport} releases each page's database resources within twelve seconds`, async () => {
    await using db = await database(shared);
    const { browser, pages, finish } = db;
    expect(browser.workers.size).toBe(1);
    expect(pages.some(({ thread }) => browser.locks.isUsedBy(thread))).toBe(
      true
    );
    await finish(
      Promise.all(pages.map(({ app }) => app.client.disconnect())),
      12_000
    );
    for (const { thread } of pages) {
      expect(thread.isOver()).toBe(false);
      expect(thread.timers.active()).toBe(0);
      expect(browser.locks.isUsedBy(thread)).toBe(false);
      expect(browser.channels.openedBy(thread)).toEqual([
        'local-database-wipe',
      ]);
    }
    expect(browser.workers.size).toBe(0);
    for (const { thread } of pages) {
      thread.end();
      expect(browser.channels.openedBy(thread)).toEqual([]);
    }
  });

  test(`${transport} starts at most forty database workers in any second across three pages when opening keeps failing`, async () => {
    const session = await virtualTimeRuntime().open(1);
    const starts: number[] = [];
    const counting: ProductScripts = {
      ...scripts,
      page: (globals) => {
        const { Worker } = globals;
        if (typeof Worker !== 'function') throw new Error('missing worker');
        return scripts.page({
          ...globals,
          Worker: new Proxy(Worker, {
            construct: (target, args) => {
              starts.push(session.ports.clock.now());
              return Reflect.construct(target, args);
            },
          }),
        });
      },
    };
    try {
      const world = startWorld(
        session,
        { scripts: counting },
        {
          tabs: 0,
          kind: { ...CHROMIUM, hasSharedWorkers: shared },
        }
      );
      world.browser.files.limitTo(0);
      for (const { at } of world.tabs) openTab(world, at);
      await session.advanceTime(60_000);
      expect(world.kept().state).not.toBe('readable');
      expect(starts.length).toBeGreaterThan(40);
      for (const [i, at] of starts.entries()) {
        const earlier = starts[i - 40];
        if (earlier !== undefined)
          expect(at - earlier).toBeGreaterThanOrEqual(1_000);
      }
    } finally {
      await session.dispose();
    }
  });

  test(`${transport} keeps every saved row at each write that folds the log, so a kill then loses nothing`, async () => {
    await using db = await database(shared);
    const { browser, finish, guest, owner, session, expectRows } = db;
    const saved = Array.from({ length: 40 }, (_, at) => at + 1);
    for (const id of saved) await finish(owner.run(insert(id)), 10);
    const states: Kept[] = [];
    using _writes = watchWrites(poolFiles(db), () => {
      states.push(keptRowsReader(browser.files, DATABASE)());
    });
    await session.advanceTime(1_900);
    expect(states).toHaveLength(0);
    expect(logBytes(db)).toBeGreaterThan(40 * 4_096);
    await session.advanceTime(200);
    expect(logBytes(db)).toBe(0);
    expect(states.length).toBeGreaterThan(2);
    for (const { rows } of states)
      expect(rows.map(({ work }) => work)).toEqual(saved);
    await session.advanceTime(60_000);
    const folded = states.length;
    await finish(guest.query(read));
    await session.advanceTime(60_000);
    expect(states).toHaveLength(folded);
    await expectRows(saved);
  });

  test(`${transport} keeps saved rows when the owner is killed before its log is folded, and the next owner folds it`, async () => {
    await using db = await database(shared);
    const { finish, guest, owner, pages, session, expectRows } = db;
    const saved = Array.from({ length: 40 }, (_, at) => at + 1);
    for (const id of saved) await finish(owner.run(insert(id)), 10);
    present(pages.shift(), 'the owning page').thread.end();
    expect(logBytes(db)).toBeGreaterThan(40 * 4_096);
    await session.advanceTime(1_000);
    await finish(guest.connect());
    expect(guest.isOwner()).toBe(true);
    await finish(guest.run(insert(41)));
    await expectRows([...saved, 41]);
    await session.advanceTime(2_100);
    expect(logBytes(db)).toBe(0);
    await expectRows([...saved, 41]);
  });

  test(`${transport} lets go of the files and of every lock when the owning page is left, even to return`, async () => {
    await using db = await database(shared);
    const { browser, finish, guest, owner, pages, session, expectRows } = db;
    await finish(owner.run(insert(1)));
    const left = present(pages.shift(), 'the owning page');
    const [worker] = browser.workers.keys();
    const pool = `opfs-sahpool:${DATABASE}`;
    expect(
      browser.locks.heldBy(present(worker, 'the database worker'))
    ).toEqual([pool]);
    expect(browser.locks.isUsedBy(left.thread)).toBe(true);
    left.leave({ toReturn: true });
    expect(browser.locks.isUsedBy(present(worker, 'the database worker'))).toBe(
      false
    );
    await session.advanceTime(1_000);
    await finish(guest.run(insert(2)));
    expect(guest.isOwner()).toBe(true);
    await expectRows([1, 2]);
  });
}

for (const shared of [true, false]) {
  test.each(['visible', 'suspended'] as const)(
    `mobile WebKit opens saved data after a lost transaction reply (%s, shared worker ${shared})`,
    async (state) => {
      const fault = loseFirstTransactionReply();
      await using db = await database(shared, fault.tampering, MOBILE_WEBKIT);
      const { session, guest, owner, finish, pages } = db;
      await finish(owner.run(insert(42)));
      const second = present(pages[1], 'returning tab');
      let calls = 0;
      const opening = guest.transaction(async (tx) => {
        calls++;
        return tx.query(read);
      });
      await session.advanceTime(500);
      expect(fault.replies()).toBe(1);
      expect(calls).toBe(0);
      if (state === 'suspended') {
        second.setHidden(true);
        second.freeze();
        await session.advanceTime(35_000);
        expect(calls).toBe(0);
        second.thaw(false);
      }
      expect(await finish(opening, 19_000)).toEqual([{ work: 42 }]);
      expect(fault.replies()).toBe(2);
      expect(calls).toBe(1);
      expect(db.reloads).toEqual([]);
      expect(db.browser.problems).toEqual([]);
      for (const page of pages.splice(0)) page.thread.end();
      await session.advanceTime(1_000);
      const reopened = db.open();
      expect(await finish(reopened.query(read))).toEqual([{ work: 42 }]);
      await db.expectRows([42]);
    }
  );
}

for (const shared of [true, false]) {
  // regression: a-suspended-tab-that-owns-the-database-blocked-startup
  test.each(['closes', 'wakes'] as const)(
    `mobile WebKit opens saved data once the suspended tab that owns it %s (shared worker ${shared})`,
    async (ending) => {
      await using db = await database(shared, {}, MOBILE_WEBKIT);
      const { session, guest, owner, finish, pages } = db;
      await finish(owner.run(insert(42)));
      const first = present(pages[0], 'owning tab');
      first.freeze();
      let calls = 0;
      const opening = guest.transaction(async (tx) => {
        calls++;
        return tx.query(read);
      });
      await session.advanceTime(31_000);
      expect(calls).toBe(0);
      if (ending === 'closes') first.thread.end();
      else first.thaw(false);
      expect(await finish(opening)).toEqual([{ work: 42 }]);
      expect(calls).toBe(1);
      expect(db.reloads).toEqual([]);
      expect(db.browser.problems).toEqual([]);
    }
  );

  test(`mobile WebKit stops waiting for a suspended tab and opens saved data after that tab closes (shared worker ${shared})`, async () => {
    await using db = await database(shared, {}, MOBILE_WEBKIT);
    const { guest, owner, finish, pages } = db;
    await finish(owner.run(insert(42)));
    present(pages[0], 'owning tab').freeze();
    let calls = 0;
    const opening = guest.transaction(async (tx) => {
      calls++;
      return tx.query(read);
    });
    await expect(finish(opening, 46_000)).rejects.toThrow(
      'RPC timed out for op "beginTx"'
    );
    expect(calls).toBe(0);
    for (const page of pages.splice(0)) page.thread.end();
    const reopened = db.open();
    expect(await finish(reopened.query(read))).toEqual([{ work: 42 }]);
    await db.expectRows([42]);
  });
}

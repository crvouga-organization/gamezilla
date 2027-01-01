import { expect, spyOn, test } from 'bun:test';
import * as pages from '@platform/browser-client/web-page-lifecycle';
import * as tabs from '@platform/browser-client/web-tab-locks';
import { createInMemoryPage } from '@platform/browser-shared/in-memory-page-lifecycle';
import { createInMemoryStorageArea } from '@platform/browser-shared/in-memory-storage-area';
import {
  createInMemoryTabLocks,
  type InMemoryTabLocks,
} from '@platform/browser-shared/in-memory-tab-locks';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv } from '@platform/kv-shared/interface';
import { KvImplWeb } from '@platform/kv-web-client/impl-kv-web';
import {
  type AppLifecycleEvent,
  createControllableLifecycle,
} from '@platform/sync-engine-shared/app-lifecycle';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import {
  type SearchDevice,
  searchActivationLog,
} from '@product/game-matchmaking-client/pending-search-activation';
import { createSearchAdmission } from '@product/game-matchmaking-client/use-search-admission';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';

const accepted = { ok: true, mutationId: 'receipt' } as const;
const control = { clientId: 'device', token: 'example-control' };
const input = { requestId: 'one', timeControl: '5+0', spaceControl: control };
function withdrawal(id: string) {
  return {
    requestId: `stop-${id}`,
    pendingFind: id,
    searchId: opponentSearchId('alice', id),
    spaceControl: control,
  };
}
const first = withdrawal('one');
const second = withdrawal('two');

function tab(
  kv: Kv,
  respond: (call: number) => Promise<MutateResult> = async () => accepted
) {
  const events: { name: string; args: unknown }[] = [];
  const life = createControllableLifecycle();
  const env: SearchDevice = {
    kv,
    lifecycle: life.lifecycle,
    actor: () => 'alice',
    device: () => 'device',
    connected: () => life.lifecycle.isForeground() && life.lifecycle.isOnline(),
    client: {
      mutate: (mutation, args) => {
        events.push({ name: mutation.name, args });
        return respond(events.length);
      },
    },
  };
  return { env, events, life, log: searchActivationLog(env) };
}

function browser() {
  const storage = createInMemoryStorageArea();
  return () => new KvImplWeb('', storage);
}

async function withBrowserLocks(
  run: (locks: InMemoryTabLocks) => Promise<void>
) {
  const locks = createInMemoryTabLocks();
  const port = spyOn(tabs, 'webTabLocks').mockReturnValue(locks);
  try {
    await run(locks);
    expect(await locks.held()).toEqual([]);
  } finally {
    port.mockRestore();
  }
}

test('another tab cannot withdraw a search while its activation awaits acknowledgement', () =>
  withBrowserLocks(async (locks) => {
    const open = browser();
    const sent = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<MutateResult>();
    const owner = tab(open(), async (n) => {
      if (n === 1) return accepted;
      sent.resolve();
      return reply.promise;
    });
    const observer = tab(open());
    const admission = createSearchAdmission(owner.env, () => first.requestId);
    const activation = admission.find(input);
    await sent.promise;
    try {
      expect(await locks.held()).toHaveLength(1);
      await observer.log.recover();
      await expect(observer.log.clear(first.pendingFind)).rejects.toThrow(
        'Search interrupted'
      );
      expect(observer.events).toEqual([]);
      expect(await observer.log.unresolved(first.searchId)).toBe(true);
    } finally {
      reply.resolve(accepted);
      await activation;
    }
    expect(await observer.log.unresolved(first.searchId)).toBe(false);
    expect(owner.events.map((event) => event.args)).toEqual([
      { ...input, phase: 'prepare' },
      { ...input, phase: 'activate' },
    ]);
  }));

async function simultaneousArms() {
  const open = browser();
  const a = tab(open()).log;
  const b = tab(open()).log;
  await Promise.all([a.unresolved('none'), b.unresolved('none')]);
  const results = await Promise.allSettled([a.arm(first), b.arm(second)]);
  try {
    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1
    );
    expect(await b.unresolved(first.searchId)).toBe(
      results[0].status === 'fulfilled'
    );
    expect(await a.unresolved(second.searchId)).toBe(
      results[1].status === 'fulfilled'
    );
  } finally {
    for (const item of results) if (item.status === 'fulfilled') item.value();
  }
  const restarted = tab(open());
  await restarted.log.recover();
  expect(restarted.events).toEqual([
    {
      name: stopFindingOpponentMutation.name,
      args: results[0].status === 'fulfilled' ? first : second,
    },
  ]);
}

test('two Web Locks clients race for one durable slot', () =>
  withBrowserLocks(simultaneousArms));
test(
  'two handles in a single process race for one durable slot',
  simultaneousArms
);

test('a mobile app that goes offline leaves its unacknowledged search for recovery', async () => {
  const kv = new KvImplInMemory();
  const owner = tab(kv);
  const release = await owner.log.arm(first);
  try {
    owner.life.setOnline(false);
    const restarted = tab(kv);
    await restarted.log.recover();
    expect(restarted.events).toEqual([
      {
        name: stopFindingOpponentMutation.name,
        args: first,
      },
    ]);
  } finally {
    release();
  }
});

test('aborting a delayed activation lets Stop finish before its reply and protects the next search', () =>
  withBrowserLocks(async () => {
    const open = browser();
    const sent = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<MutateResult>();
    const owner = tab(open(), async (n) => {
      if (n !== 2) return accepted;
      sent.resolve();
      return reply.promise;
    });
    const controller = new AbortController();
    const admission = createSearchAdmission(owner.env, () => first.requestId);
    const activation = admission.find(input, controller.signal);
    await sent.promise;
    controller.abort();
    await Promise.all([
      admission.withdrawPending(first.pendingFind, first.searchId),
      expect(activation).rejects.toThrow('Search interrupted'),
    ]);
    expect(owner.events[2]).toEqual({
      name: stopFindingOpponentMutation.name,
      args: first,
    });
    const next = tab(open());
    const release = await next.log.arm(second);
    try {
      reply.resolve(accepted);
      await owner.log.recover(first.pendingFind);
      expect(owner.events).toHaveLength(3);
      expect(await next.log.unresolved(second.searchId)).toBe(true);
      await next.log.clear(second.pendingFind);
    } finally {
      release();
    }
  }));

test('a second tab makes progress while another is cancelling and takes over if the first backgrounds', () =>
  withBrowserLocks(async (locks) => {
    const open = browser();
    const sent = Promise.withResolvers<void>();
    const response = Promise.withResolvers<MutateResult>();
    const owner = tab(open(), () => {
      sent.resolve();
      return response.promise;
    });
    const contender = tab(open());
    const release = await owner.log.arm(first);
    release();
    const attempt = owner.log.recover();
    await sent.promise;
    try {
      await contender.log.recover();
      await expect(contender.log.arm(second)).rejects.toThrow(
        'still being checked'
      );
      expect(contender.events).toEqual([]);
      expect(await contender.log.unresolved(first.searchId)).toBe(true);
      expect(await locks.held()).toHaveLength(1);
      owner.life.setForeground(false);
      await expect(attempt).rejects.toThrow('confirm cancellation');
      await contender.log.recover();
      expect(contender.events).toEqual(owner.events);
      expect(await contender.log.unresolved(first.searchId)).toBe(false);
      const next = await contender.log.arm(second);
      try {
        response.resolve(accepted);
        release();
        await owner.log.recover();
        expect(owner.events).toHaveLength(1);
        expect(await contender.log.unresolved(second.searchId)).toBe(true);
        await contender.log.clear(second.pendingFind);
      } finally {
        next();
      }
    } finally {
      response.resolve(accepted);
    }
  }));

test('a resumed owner cannot acknowledge a search another tab has already rolled back', () =>
  withBrowserLocks(async () => {
    const open = browser();
    const owner = tab(open());
    const other = tab(open());
    const release = await owner.log.arm(first);
    try {
      owner.life.setForeground(false);
      await other.log.recover();
      owner.life.setForeground(true);
      expect(other.events).toHaveLength(1);
      await expect(owner.log.clear(first.pendingFind)).rejects.toThrow(
        'Search interrupted'
      );
    } finally {
      release();
    }
  }));

test('a failed rollback keeps the original stop for a new handle and cannot be overwritten', () =>
  withBrowserLocks(async () => {
    const open = browser();
    const owner = tab(open(), async () => {
      throw new Error('No reply');
    });
    const release = await owner.log.arm(first);
    release();
    await expect(owner.log.recover()).rejects.toThrow('No reply');
    const restarted = tab(open());
    await expect(restarted.log.arm(second)).rejects.toThrow(
      'still being checked'
    );
    await restarted.log.recover(second.pendingFind);
    expect(restarted.events).toEqual([]);
    await restarted.log.recover();
    expect(restarted.events).toEqual(owner.events);
    expect(await restarted.log.unresolved(first.searchId)).toBe(false);
  }));

test.each(['leave', 'freeze'] as const)(
  'another tab recovers immediately on page %s without a reply from the old tab',
  (event) =>
    withBrowserLocks(async () => {
      const open = browser();
      const page = createInMemoryPage();
      const port = spyOn(pages, 'webPageLifecycle').mockReturnValue(page.page);
      try {
        const owner = tab(open());
        const release = await owner.log.arm(first);
        try {
          if (event === 'leave') page.leave(true);
          else page.freeze();
          const other = tab(open());
          await other.log.recover();
          expect(other.events).toEqual([
            {
              name: stopFindingOpponentMutation.name,
              args: first,
            },
          ]);
          expect(await other.log.unresolved(first.searchId)).toBe(false);
        } finally {
          release();
        }
      } finally {
        port.mockRestore();
      }
    })
);

test('a hard restart loses the live owner and keeps the original withdrawal', async () => {
  const open = browser();
  const locks = createInMemoryTabLocks();
  const port = spyOn(tabs, 'webTabLocks').mockReturnValue(locks);
  try {
    const crashed = tab(open());
    const release = await crashed.log.arm(first);
    try {
      expect(await locks.held()).toHaveLength(1);
      port.mockReturnValue(createInMemoryTabLocks());
      const restarted = tab(open());
      await restarted.log.recover();
      await tab(open()).log.recover();
      expect(restarted.events).toEqual([
        { name: stopFindingOpponentMutation.name, args: first },
      ]);
      expect(await restarted.log.unresolved(first.searchId)).toBe(false);
    } finally {
      release();
    }
  } finally {
    port.mockRestore();
  }
});

test('an observer rechecks a stale read after the owner acknowledges and releases', () =>
  withBrowserLocks(async () => {
    const open = browser();
    const owner = tab(open());
    const kv = open();
    const observer = tab(kv);
    const release = await owner.log.arm(first);
    const get = kv.get.bind(kv);
    const stale = spyOn(kv, 'get').mockImplementationOnce(async (key) => {
      const row = await get(key);
      await owner.log.clear(first.pendingFind);
      release();
      return row;
    });
    try {
      await observer.log.recover();
      expect(observer.events).toEqual([]);
      expect(await observer.log.unresolved(first.searchId)).toBe(false);
    } finally {
      stale.mockRestore();
      release();
    }
  }));

test('an existing connection or foreground event keeps ownership until release', () =>
  withBrowserLocks(async () => {
    const open = browser();
    const listeners = new Set<(event: AppLifecycleEvent) => void>();
    const owner = searchActivationLog({
      ...tab(open()).env,
      lifecycle: {
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
    });
    const release = await owner.arm(first);
    try {
      expect(listeners.size).toBe(1);
      for (const announce of listeners) {
        announce('foreground');
        announce('online');
      }
      const observer = tab(open());
      await observer.log.recover();
      expect(observer.events).toEqual([]);
      await owner.clear(first.pendingFind);
    } finally {
      release();
    }
    expect(listeners.size).toBe(0);
  }));

test('a failed lock request never falls back to writing an unprotected activation', async () => {
  const open = browser();
  const owner = tab(open());
  const port = spyOn(tabs, 'webTabLocks').mockReturnValue({
    held: async () => [],
    hold: async () => {
      throw new Error('Lock denied');
    },
  });
  try {
    await expect(owner.log.arm(first)).rejects.toThrow('Lock denied');
    expect(await owner.log.unresolved(first.searchId)).toBe(false);
  } finally {
    port.mockRestore();
  }
});

test('the cancelling tab waits for its own lock to be returned without making a peer wait', async () => {
  const open = browser();
  const owner = tab(open());
  const observer = tab(open());
  const locks = createInMemoryTabLocks();
  const returning = Promise.withResolvers<void>();
  const returned = Promise.withResolvers<void>();
  const port = spyOn(tabs, 'webTabLocks').mockReturnValue({
    held: locks.held,
    hold: (name, options, work) =>
      locks.hold(name, options, async (mine) => {
        const result = await work(mine);
        if (mine && options.ifAvailable) {
          returning.resolve();
          await returned.promise;
        }
        return result;
      }),
  });
  try {
    const release = await owner.log.arm(first);
    const cancelling = searchActivationLog(owner.env);
    await Promise.all([cancelling.previous(), observer.log.previous()]);
    release();
    await returning.promise;
    const cancel = cancelling.recover(first.pendingFind);
    await observer.log.recover();
    expect(observer.events).toEqual([]);
    expect(await observer.log.previous()).toBe(first.searchId);
    returned.resolve();
    await cancel;
    expect(owner.events).toEqual([
      { name: stopFindingOpponentMutation.name, args: first },
    ]);
    expect(await observer.log.previous()).toBeUndefined();
  } finally {
    returned.resolve();
    port.mockRestore();
  }
});

test('a duplicate Stop cannot claim the slot again just as a new search starts', () =>
  withBrowserLocks(async () => {
    const open = browser();
    const sent = Promise.withResolvers<void>();
    const response = Promise.withResolvers<MutateResult>();
    const owner = tab(open(), () => {
      sent.resolve();
      return response.promise;
    });
    const release = await owner.log.arm(first);
    release();
    const stop = owner.log.recover(first.pendingFind);
    await sent.promise;
    const duplicate = owner.log.recover(first.pendingFind);
    const next = tab(open());
    expect(await next.log.previous()).toBe(first.searchId);
    response.resolve(accepted);
    await stop;
    const finish = await next.log.arm(second);
    try {
      await duplicate;
      expect(owner.events).toHaveLength(1);
      expect(await owner.log.previous()).toBe(second.searchId);
      await next.log.clear(second.pendingFind);
    } finally {
      finish();
    }
  }));

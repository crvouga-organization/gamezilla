import { expect, spyOn, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import * as tabs from '@platform/browser-client/web-tab-locks';
import { createInMemoryStorageArea } from '@platform/browser-shared/in-memory-storage-area';
import { createInMemoryTabLocks } from '@platform/browser-shared/in-memory-tab-locks';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvImplWeb } from '@platform/kv-web-client/impl-kv-web';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import {
  type SearchDevice,
  searchActivationLog,
  UnconfirmedWithdrawal,
} from '@product/game-matchmaking-client/pending-search-activation';
import { createSearchAdmission } from '@product/game-matchmaking-client/use-search-admission';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';

const ticket = {
  requestId: 'withdraw-one',
  pendingFind: 'one',
  searchId: opponentSearchId('alice', 'one'),
  spaceControl: { clientId: 'device', token: 'control' },
};
const accepted = { ok: true, mutationId: ticket.requestId } as const;

function fixture() {
  const storage = createInMemoryStorageArea();
  const life = createControllableLifecycle();
  const { clock, timers } = createHarnessClock();
  const locks = createInMemoryTabLocks();
  const queued = Promise.withResolvers<string>();
  const port = spyOn(tabs, 'webTabLocks').mockReturnValue({
    held: locks.held,
    hold(name, options, work) {
      const result = locks.hold(name, options, work);
      if (locks.waiting(name)) queued.resolve(name);
      return result;
    },
  });
  const withdrawals: unknown[] = [];
  const env: SearchDevice = {
    kv: new KvImplWeb('', storage),
    actor: () => 'alice',
    device: () => 'device',
    lifecycle: life.lifecycle,
    connected: () => life.lifecycle.isForeground() && life.lifecycle.isOnline(),
    timers,
    client: {
      mutate: async () => {
        throw new Error('Unexpected queued upload');
      },
    },
    withdraw: async (target) => {
      withdrawals.push(target);
      return accepted;
    },
  };
  const log = searchActivationLog(env);
  const admission = createSearchAdmission(env, () => ticket.requestId);
  return {
    env,
    log,
    storage,
    locks,
    life,
    clock,
    withdrawals,
    queued: queued.promise,
    cancel: () =>
      admission.withdrawPending(ticket.pendingFind, ticket.searchId),
    [Symbol.dispose]: () => port.mockRestore(),
  };
}

async function peerRecovering(
  host: ReturnType<typeof fixture>,
  sameHandle = false
) {
  const release = await host.log.arm(ticket);
  release();
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<MutateResult>();
  const peer = searchActivationLog({
    ...host.env,
    kv: sameHandle ? host.env.kv : new KvImplWeb('', host.storage),
    lifecycle: createControllableLifecycle().lifecycle,
    client: {
      mutate: () => {
        started.resolve();
        return reply.promise;
      },
    },
  });
  const result = peer.recover().then(
    () => true,
    () => false
  );
  await Promise.race([started.promise, result]);
  return {
    result,
    reply,
    [Symbol.asyncDispose]: async () => {
      reply.resolve(accepted);
      await result;
    },
  };
}

async function waitingForSlot(
  host: ReturnType<typeof fixture>,
  cancel: Promise<void>
) {
  const key = await Promise.race([host.queued, cancel.then(() => undefined)]);
  const name = present(
    key,
    'Cancel cannot complete while the peer is awaiting a reply'
  );
  expect(host.locks.waiting(name)).toBe(1);
  expect(host.withdrawals).toEqual([]);
  expect(await host.log.unresolved(ticket.searchId)).toBe(true);
  return name;
}

test.each(['another tab', 'this tab'])(
  'Cancel takes over the same ticket if recovery in %s loses its connection',
  async (tab) => {
    using host = fixture();
    await using peer = await peerRecovering(host, tab === 'this tab');
    const cancel = host.cancel();
    await waitingForSlot(host, cancel);
    peer.reply.reject(new Error('The peer went offline'));
    expect(await peer.result).toBe(false);
    await cancel;
    expect(host.withdrawals).toEqual([ticket]);
    expect(await host.log.previous()).toBeUndefined();
    expect(host.clock.pendingOneShotCount()).toBe(0);
    expect(await host.locks.held()).toEqual([]);
  }
);

test('Cancel accepts a verified recovery on the same handle without sending a duplicate', async () => {
  using host = fixture();
  await using peer = await peerRecovering(host, true);
  const cancel = host.cancel();
  await waitingForSlot(host, cancel);
  peer.reply.resolve(accepted);
  expect(await peer.result).toBe(true);
  await cancel;
  expect(host.withdrawals).toEqual([]);
  expect(await host.log.previous()).toBeUndefined();
  expect(host.clock.pendingOneShotCount()).toBe(0);
  expect(await host.locks.held()).toEqual([]);
});

test.each(['deadline', 'offline', 'background'])(
  'a waiting Cancel abandons its request on %s and cannot later acquire the slot',
  async (cause) => {
    using host = fixture();
    await using peer = await peerRecovering(host);
    const cancel = host.cancel();
    const name = await waitingForSlot(host, cancel);
    if (cause === 'deadline')
      host.clock.set(present(host.clock.nextDueAt(), 'a bounded lock wait'));
    if (cause === 'offline') host.life.setOnline(false);
    if (cause === 'background') host.life.setForeground(false);
    await expect(cancel).rejects.toBeInstanceOf(UnconfirmedWithdrawal);
    await expect(cancel).rejects.toMatchObject({
      pendingFind: ticket.pendingFind,
    });
    expect(host.locks.waiting(name)).toBe(0);
    expect(host.clock.pendingOneShotCount()).toBe(0);
    host.life.setOnline(true);
    host.life.setForeground(true);
    peer.reply.reject(new Error('No reply'));
    expect(await peer.result).toBe(false);
    expect(host.withdrawals).toEqual([]);
    expect(await host.log.previous()).toBe(ticket.searchId);
    await host.cancel();
    expect(host.withdrawals).toEqual([ticket]);
    expect(await host.log.previous()).toBeUndefined();
  }
);

test('without a deadline Cancel fails closed while a different tab owns the ticket', async () => {
  using host = fixture();
  await using peer = await peerRecovering(host);
  const { timers: _timers, ...env } = host.env;
  await expect(
    searchActivationLog(env).cancel(ticket.pendingFind)
  ).rejects.toBeInstanceOf(UnconfirmedWithdrawal);
  expect(host.withdrawals).toEqual([]);
  expect(await host.log.previous()).toBe(ticket.searchId);
  peer.reply.resolve(accepted);
  expect(await peer.result).toBe(true);
});

test('an activation acknowledged by its own tab cannot count as a successful Cancel in another tab', async () => {
  using host = fixture();
  const activating = searchActivationLog({
    ...host.env,
    kv: new KvImplWeb('', host.storage),
  });
  const release = await activating.arm(ticket);
  const cancel = host.cancel();
  try {
    await waitingForSlot(host, cancel);
    await activating.clear(ticket.pendingFind);
  } finally {
    release();
  }
  await expect(cancel).rejects.toBeInstanceOf(UnconfirmedWithdrawal);
  expect(host.withdrawals).toEqual([]);
  expect(host.clock.pendingOneShotCount()).toBe(0);
});

test('a stale Cancel cannot send a replacement withdrawal for the same search', async () => {
  using host = fixture();
  const owner = searchActivationLog({
    ...host.env,
    kv: new KvImplWeb('', host.storage),
  });
  const replacement = { ...ticket, requestId: 'another-withdrawal' };
  const release = await owner.arm(ticket);
  const get = host.env.kv.get.bind(host.env.kv);
  const stale = spyOn(host.env.kv, 'get').mockImplementationOnce(
    async (key) => {
      const row = await get(key);
      await owner.clear(ticket.pendingFind);
      release();
      const finish = await owner.arm(replacement);
      finish();
      return row;
    }
  );
  try {
    await expect(host.cancel()).rejects.toBeInstanceOf(UnconfirmedWithdrawal);
    expect(host.withdrawals).toEqual([]);
    expect(await host.log.previous()).toBe(ticket.searchId);
    await host.cancel();
    expect(host.withdrawals).toEqual([replacement]);
  } finally {
    stale.mockRestore();
    release();
  }
});

test.each(['actor', 'device'] as const)(
  'a changed %s cannot withdraw the ticket after acquiring the lock',
  async (key) => {
    using host = fixture();
    await using peer = await peerRecovering(host);
    const identity = { actor: 'alice', device: 'device' };
    const observer = searchActivationLog({
      ...host.env,
      actor: () => identity.actor,
      device: () => identity.device,
    });
    const cancel = observer.cancel(ticket.pendingFind);
    await waitingForSlot(host, cancel);
    identity[key] = 'replacement';
    peer.reply.reject(new Error('The peer went offline'));
    expect(await peer.result).toBe(false);
    await expect(cancel).rejects.toThrow('connection');
    expect(host.withdrawals).toEqual([]);
    expect(await host.log.previous()).toBe(ticket.searchId);
    expect(host.clock.pendingOneShotCount()).toBe(0);
    expect(await host.locks.held()).toEqual([]);
  }
);

test('control loss reaches Cancel even when it joins automatic rollback', async () => {
  using host = fixture();
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<MutateResult>();
  const log = searchActivationLog({
    ...host.env,
    withdraw: () => {
      started.resolve();
      return reply.promise;
    },
  });
  const release = await log.arm(ticket);
  release();
  const rollback = log.recover(ticket.pendingFind);
  await started.promise;
  const cancel = log.cancel(ticket.pendingFind);
  const failure = {
    rule: 'withdraw',
    code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
    message: 'Use this device before changing the game.',
  };
  reply.resolve({ ok: false, failures: [failure] });
  await rollback;
  await expect(cancel).rejects.toMatchObject({
    code: failure.code,
    message: failure.message,
  });
  expect(await host.log.previous()).toBeUndefined();
});

test('exhausting direct withdrawals exposes the ticket for Retry without dropping it', async () => {
  using host = fixture();
  const attempts: unknown[] = [];
  const log = searchActivationLog({
    ...host.env,
    async withdraw(stop) {
      attempts.push(stop);
      throw new Error('Lost reply');
    },
  });
  const release = await log.arm(ticket);
  release();
  const cancel = log.cancel(ticket.pendingFind);
  await expect(cancel).rejects.toBeInstanceOf(UnconfirmedWithdrawal);
  await expect(cancel).rejects.toMatchObject({
    pendingFind: ticket.pendingFind,
  });
  expect(attempts).toEqual([ticket, ticket, ticket]);
  expect(await log.previous()).toBe(ticket.searchId);
  await host.cancel();
  expect(host.withdrawals).toEqual([ticket]);
});

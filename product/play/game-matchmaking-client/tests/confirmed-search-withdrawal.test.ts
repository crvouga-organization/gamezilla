import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import type { ConfirmedStop } from '@product/game-matchmaking-client/confirmed-search-withdrawal';
import { runOptimisticStop } from '@product/game-matchmaking-client/optimistic-commands';
import {
  type SearchDevice,
  searchActivationLog,
  UnconfirmedWithdrawal,
} from '@product/game-matchmaking-client/pending-search-activation';
import type { MultiplayerSearchRow } from '@product/game-matchmaking-client/use-multiplayer-data';
import { createSearchAdmission } from '@product/game-matchmaking-client/use-search-admission';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { flush } from 'solid-js';
import { createRaceHarness, searchRow } from './optimistic-search-fixture';

const control = { clientId: 'phone', token: 'phone-control' };
const request = {
  requestId: 'find-one',
  spaceControl: control,
  timeControl: 'fixture/5+0',
};
const stop = {
  requestId: 'stop-one',
  pendingFind: request.requestId,
  searchId: opponentSearchId('alice', request.requestId),
  spaceControl: control,
};
const accepted = { ok: true, mutationId: 'accepted' } as const;
const waiting = {
  ...searchRow(stop.searchId, 'waiting'),
  lease_until_ms: 35_000,
};

async function searching(
  reply: () => Promise<MutateResult> = async () => accepted
) {
  const device = { actor: 'alice', id: 'phone', online: true, writable: true };
  const sent: string[] = [];
  const attempts: unknown[] = [];
  const env: SearchDevice = {
    kv: new KvImplInMemory(),
    actor: () => device.actor,
    device: () => device.id,
    connected: () => device.online,
    mayStart: () => device.writable,
    client: {
      mutate: async (mutation) => {
        sent.push(mutation.name);
        return accepted;
      },
    },
    withdraw: async (ticket) => {
      attempts.push(ticket);
      return reply();
    },
  };
  const admission = createSearchAdmission(env, () => stop.requestId);
  await admission.find(request);
  const target: ConfirmedStop = {
    searchId: stop.searchId,
    row: () => waiting,
    now: () => 15_000,
    pending: async () => 1,
  };
  return {
    admission,
    attempts,
    device,
    sent,
    target,
    journal: searchActivationLog(env),
  };
}

test('only a blocked upload for the acknowledged ticket uses its stored cancellation proof', async () => {
  const { admission, attempts, sent, target, journal } = await searching();
  const withdraw = admission.withdrawConfirmed;
  expect(await withdraw({ ...target, pending: async () => 0 })).toBe(false);
  expect(await withdraw({ ...target, searchId: 'another' })).toBe(false);
  expect(attempts).toEqual([]);
  expect(await withdraw(target)).toBe(true);
  expect(await withdraw(target)).toBe(false);
  expect(attempts).toEqual([stop]);
  expect(sent).toEqual([
    'preparedOpponentSearch@v1',
    'preparedOpponentSearch@v1',
  ]);
  expect(await journal.previous()).toBeUndefined();
});

test.each([
  { search_id: opponentSearchId('alice', 'replacement') },
  { space_id: 'elsewhere' },
  { standing: 'matched' },
  { match_id: 'new-game' },
  { standing: 'ended' },
  { lease_until_ms: 15_000 },
  { lease_until_ms: null },
])(
  'a changed or expired ticket cannot be withdrawn after checking pending uploads (%j)',
  async (change) => {
    const { admission, target, attempts, journal } = await searching();
    let row: MultiplayerSearchRow = waiting;
    await expect(
      admission.withdrawConfirmed({
        ...target,
        row: () => row,
        pending: async () => {
          row = { ...waiting, ...change };
          return 1;
        },
      })
    ).rejects.toThrow('Search interrupted');
    expect(attempts).toEqual([]);
    expect(await journal.previous()).toBeUndefined();
  }
);

test.each([
  { actor: 'bob' },
  { id: 'laptop' },
  { online: false },
  { writable: false },
])(
  'the accepting player and device must still be able to send when cancelling (%j)',
  async (change) => {
    const { admission, target, attempts, device, journal } = await searching();
    Object.assign(device, change);
    await expect(admission.withdrawConfirmed(target)).rejects.toThrow(
      'Search interrupted'
    );
    expect(attempts).toEqual([]);
    expect(await journal.previous()).toBeUndefined();
  }
);

test('a refused confirmed withdrawal never falls through to ordinary Stop or a takeover', async () => {
  const { admission, target, attempts, journal } = await searching(
    async () => ({
      ok: false,
      failures: [
        {
          code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
          rule: 'control',
          message: 'Use this device',
        },
      ],
    })
  );
  const h = createRaceHarness({ initialSearch: waiting });
  try {
    await expect(
      runOptimisticStop(h.reads, {
        ...h.commands,
        withdrawConfirmed: () => admission.withdrawConfirmed(target),
      })
    ).rejects.toMatchObject({ code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED' });
    expect(h.calls).toEqual([]);
    expect(attempts).toEqual([stop]);
    expect(await journal.previous()).toBeUndefined();
    expect(h.search()).toEqual(waiting);
  } finally {
    h.dispose();
  }
});

test('loss of every reply keeps a confirmed Stop retryable without renewing or switching the search', async () => {
  const { admission, target, attempts, journal } = await searching(async () => {
    if (attempts.length <= 3) throw new Error('Lost reply');
    return accepted;
  });
  const h = createRaceHarness({ initialSearch: waiting });
  try {
    await expect(
      runOptimisticStop(h.reads, {
        ...h.commands,
        withdrawConfirmed: () => admission.withdrawConfirmed(target),
      })
    ).rejects.toBeInstanceOf(UnconfirmedWithdrawal);
    flush();
    expect(h.calls).toEqual([]);
    expect(attempts).toEqual([stop, stop, stop]);
    expect(h.search()).toBeNull();
    expect(h.optimistic.search()).toMatchObject({
      kind: 'stopping',
      stoppedSearchId: stop.searchId,
      unconfirmedFind: stop.pendingFind,
    });
    await expect(h.begin('next', 'fixture/3+0')).rejects.toBeInstanceOf(
      UnconfirmedWithdrawal
    );
    expect(h.calls).toEqual([]);
    expect(await journal.previous()).toBe(stop.searchId);
    await journal.cancel(stop.pendingFind);
    expect(attempts).toEqual([stop, stop, stop, stop]);
    expect(await journal.previous()).toBeUndefined();
  } finally {
    h.dispose();
  }
});

test.each(['match', 'replacement search'])(
  'an unconfirmed Stop yields to a %s after losing the activation reply',
  async (outcome) => {
    const sent = Promise.withResolvers<void>();
    const h = createRaceHarness({ lostResponse: { committed: sent.resolve } });
    try {
      const find = h.begin(stop.pendingFind, request.timeControl);
      await sent.promise;
      await expect(
        runOptimisticStop(h.reads, {
          ...h.commands,
          withdrawPending: async (pendingFind) => {
            throw new UnconfirmedWithdrawal(pendingFind);
          },
        })
      ).rejects.toBeInstanceOf(UnconfirmedWithdrawal);
      await find;
      flush();
      expect(h.search()).toBeNull();
      expect(h.optimistic.search()).toMatchObject({
        kind: 'stopping',
        stoppedSearchId: stop.searchId,
        unconfirmedFind: stop.pendingFind,
      });
      const row =
        outcome === 'match'
          ? { ...searchRow(stop.searchId, 'matched'), match_id: 'game' }
          : searchRow(opponentSearchId('alice', 'other'), 'waiting');
      h.receive(row);
      expect(h.optimistic.search()).toBeNull();
      expect(h.search()).toEqual(row);
      expect(h.calls).toEqual(['findChessOpponent']);
    } finally {
      h.dispose();
    }
  }
);

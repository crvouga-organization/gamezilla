import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import {
  type SearchDevice,
  searchActivationLog,
} from '@product/game-matchmaking-client/pending-search-activation';
import { createSearchAdmission } from '@product/game-matchmaking-client/use-search-admission';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';

const control = { clientId: 'phone', token: 'phone-control' };
const input = {
  requestId: 'find-one',
  spaceControl: control,
  timeControl: '5+0',
  stakes: 'casual',
};
const expected = {
  requestId: 'stop-one',
  searchId: opponentSearchId('alice', input.requestId),
  pendingFind: input.requestId,
  spaceControl: control,
};
const accepted = { ok: true, mutationId: 'result' } as const;
const refused = {
  ok: false,
  failures: [
    {
      rule: 'run',
      code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
      message: 'Control changed.',
    },
  ],
} as const;

function phone(onCall: (number: number) => Promise<MutateResult>) {
  const kv = new KvImplInMemory();
  const session = { actor: 'alice', device: 'phone', online: true };
  const events: { name: string; args: unknown }[] = [];
  const env: SearchDevice = {
    kv,
    actor: () => session.actor,
    device: () => session.device,
    connected: () => session.online,
    client: {
      mutate: async (mutation, args) => {
        events.push({ name: mutation.name, args });
        return onCall(events.length);
      },
    },
  };
  const admission = createSearchAdmission(env, () => expected.requestId);
  return { events, env, kv, session, admission };
}

test('only the acknowledged activation may leave a waiting ticket', async () => {
  const { admission, env, events } = phone(async () => accepted);
  const result = await admission.find(input);
  expect(result.ok).toBe(true);
  const log = searchActivationLog(env);
  await log.recover();
  expect(await log.unresolved(expected.searchId)).toBe(false);
  expect(events).toEqual(
    ['prepare', 'activate'].map((phase) => ({
      name: preparedOpponentSearchMutation.name,
      args: { ...input, phase },
    }))
  );
  await admission.withdrawPending(input.requestId, expected.searchId);
  expect(events.at(-1)).toEqual({
    name: stopFindingOpponentMutation.name,
    args: expected,
  });
});

test.each(['actor', 'device'] as const)(
  'changing %s during prepare prevents activation',
  async (field) => {
    const { admission, session, events } = phone(async () => {
      session[field] = 'different';
      return accepted;
    });
    await expect(admission.find(input)).rejects.toThrow('Search interrupted');
    expect(events).toHaveLength(1);
  }
);

test('an aborted preparation cannot take over the other device', async () => {
  const controller = new AbortController();
  const { admission, events } = phone(async () => {
    controller.abort();
    return refused;
  });
  await expect(admission.find(input, controller.signal)).rejects.toThrow(
    'Search interrupted'
  );
  expect(events).toHaveLength(1);
});

test('leaving a pending HTTP preparation releases Find before its reply', async () => {
  const controller = new AbortController();
  const started = Promise.withResolvers<void>();
  const held = Promise.withResolvers<MutateResult>();
  const { admission, env, events } = phone(() => {
    started.resolve();
    return held.promise;
  });
  const searching = admission.find(input, controller.signal);
  await started.promise;
  controller.abort();
  await expect(searching).rejects.toThrow('Search interrupted');
  held.resolve(accepted);
  await held.promise;
  expect(await searchActivationLog(env).previous()).toBeUndefined();
  expect(events).toHaveLength(1);
});

test('a negotiated preparation is the only send before arming the activation', async () => {
  const { env, events } = phone(async () => accepted);
  const sends: unknown[] = [];
  const admission = createSearchAdmission(
    {
      ...env,
      prepare: () => ({
        current: () => true,
        async send(request) {
          sends.push(request);
          expect(events).toEqual([]);
          expect(await searchActivationLog(env).previous()).toBeUndefined();
          return accepted;
        },
      }),
    },
    () => expected.requestId
  );
  expect(await admission.find(input)).toEqual(accepted);
  expect(sends).toEqual([{ ...input, phase: 'prepare' }]);
  expect(events).toEqual([
    {
      name: preparedOpponentSearchMutation.name,
      args: { ...input, phase: 'activate' },
    },
  ]);
});

test('a storage failure stops the search before sending its activation', async () => {
  const { kv, events, admission } = phone(async () => {
    kv.armFault(new Error('No storage'));
    return accepted;
  });
  await expect(admission.find(input)).rejects.toThrow('No storage');
  expect(events).toHaveLength(1);
});

test('an activation refusal cannot trigger an automatic takeover', async () => {
  const { admission, events, env } = phone(async (n) =>
    n === 1 ? accepted : refused
  );
  expect(await admission.find(input)).toEqual(refused);
  expect(events.map((e) => e.name)).toEqual([
    preparedOpponentSearchMutation.name,
    preparedOpponentSearchMutation.name,
    stopFindingOpponentMutation.name,
  ]);
  expect(await searchActivationLog(env).unresolved(expected.searchId)).toBe(
    false
  );
});

test('a second observer ignores the active ticket until its owner has abandoned it', async () => {
  const { events, env } = phone(async () => accepted);
  const first = searchActivationLog(env);
  const second = searchActivationLog(env);
  const release = await first.arm(expected);
  await second.recover();
  expect(events).toHaveLength(0);
  expect(await second.unresolved(expected.searchId)).toBe(true);
  release();
  await Promise.all([first.recover(), second.recover()]);
  expect(events).toEqual([
    { name: stopFindingOpponentMutation.name, args: expected },
  ]);
});

test('an unacknowledged stop survives account and device changes until its own session returns', async () => {
  const { admission, events, env, session } = phone(async (n) => {
    if (n === 2) {
      session.online = false;
      throw new Error('Disconnected');
    }
    return accepted;
  });
  await expect(admission.find(input)).rejects.toThrow('Disconnected');
  session.online = true;
  session.actor = 'bob';
  await searchActivationLog(env).recover();
  session.actor = 'alice';
  session.device = 'other';
  await searchActivationLog(env).recover();
  expect(events).toHaveLength(2);
  session.device = 'phone';
  await admission.find({ ...input, requestId: 'find-two', stakes: 'rated' });
  expect(events[2]).toEqual({
    name: stopFindingOpponentMutation.name,
    args: expected,
  });
  expect(events[3]?.args).toMatchObject({ phase: 'prepare', stakes: 'rated' });
  expect(events).toHaveLength(5);
});

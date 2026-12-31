import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { HarnessProcessDied } from './harness-process-died';
import {
  oweRestart,
  prepareClientsForInSync,
  resetClockSkews,
} from './pool-support';
import { queuedMutations } from './queued-mutations';
import {
  driveToSettled,
  driveWhilePending,
  requireClient,
  resolveMutation,
  subscriptionKey,
  subscriptions,
} from './regression-support';
import type { SyncHarness } from './scenario-system';
import type { AddClientArgs } from './types';

export const addClient = defineAction({
  name: 'addClient',
  act: async (s: SyncHarness, arg: string | AddClientArgs) => {
    const args: AddClientArgs =
      typeof arg === 'string' ? { id: arg, actorId: arg } : arg;
    await s.addClient(args);
  },
});

async function submit(
  s: SyncHarness,
  clientId: string,
  named: Mutation<unknown> | string,
  args: unknown
): Promise<void> {
  const mutation = resolveMutation(s, named);
  const client = requireClient(s, clientId);
  const { savedMutations } = s.runtime;
  const { dbBundle } = client;
  const result = await client
    .mutate(mutation, args)
    .catch(async (error: unknown) => {
      if (error instanceof HarnessProcessDied) {
        const queued = await queuedMutations(dbBundle);
        const known = new Set(savedMutations.map((saved) => saved.mutationId));
        for (const { id } of queued)
          if (!known.has(id)) savedMutations.push({ clientId, mutationId: id });
      }
      throw error;
    });
  if (result.ok)
    savedMutations.push({ clientId, mutationId: result.mutationId });
  s.runtime.lastMutation.set(
    clientId,
    result.ok
      ? { ok: true, mutationId: result.mutationId, failures: [] }
      : { ok: false, mutationId: null, failures: result.failures }
  );
}

export const mutate = defineAction({
  name: 'mutate',
  act: submit,
});

export const startMutate = defineAction({
  name: 'startMutate',
  act: (
    s: SyncHarness,
    clientId: string,
    named: Mutation<unknown> | string,
    args: unknown
  ) => {
    s.runtime.lastMutation.delete(clientId);
    void submit(s, clientId, named, args).catch((error: unknown) => {
      if (!(error instanceof HarnessProcessDied)) throw error;
      if (!s.clients.has(clientId)) oweRestart(s, clientId);
    });
  },
});

export const online = defineAction({
  name: 'online',
  act: (s: SyncHarness, clientId: string, value: boolean) => {
    requireClient(s, clientId).online(value);
  },
});

export const clearLocalData = defineAction({
  name: 'clearLocalData',
  act: async (s: SyncHarness, clientId: string, reason: string) => {
    await requireClient(s, clientId).clearLocalData(reason);
  },
});

export const nudge = defineAction({
  name: 'nudge',
  pool: false,
  act: async (s: SyncHarness, clientId: string) => {
    const client = requireClient(s, clientId);
    await driveWhilePending(s, () => client.nudge());
  },
});

export const subscribe = defineAction({
  name: 'subscribe',
  act: async (
    s: SyncHarness,
    clientId: string,
    queryName: string,
    params?: Record<string, unknown>
  ) => {
    const sub = requireClient(s, clientId).subscribe(queryName, params ?? {});
    subscriptions(s).set(subscriptionKey(clientId, queryName), sub);
    await driveToSettled(
      s,
      `subscribe:${clientId}:${queryName}`,
      () => sub.ready
    );
  },
});

export const unsubscribe = defineAction({
  name: 'unsubscribe',
  pool: false,
  act: (s: SyncHarness, clientId: string, queryName: string) => {
    const key = subscriptionKey(clientId, queryName);
    const bag = subscriptions(s);
    bag.get(key)?.[Symbol.dispose]();
    bag.delete(key);
  },
});

export const recoverAll = defineAction({
  name: 'recoverAll',
  act: async (s: SyncHarness) => {
    await prepareClientsForInSync(s);
    resetClockSkews(s);
    await s.recoverAll();
  },
});

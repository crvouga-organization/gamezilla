import { unsafe } from '@platform/sql-shared/sql';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { HarnessProcessDied } from './harness-process-died';
import {
  oweRestart,
  prepareClientsForInSync,
  resetClockSkews,
} from './pool-support';
import { pumpInSync } from './pump';
import { queuedMutations } from './queued-mutations';
import type { PostRows } from './regression-support';
import {
  driveToSettled,
  driveWhilePending,
  requireClient,
  resolveMutation,
  SUBSCRIBE_ALL_BUDGET_MS,
  subscriptionKey,
  subscriptions,
} from './regression-support';
import type { SyncHarness } from './scenario-system';
import type { StoragePressureKind } from './storage-pressure';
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

export const mutateWhileFull = defineAction({
  name: 'mutateWhileFull',
  act: async (
    s: SyncHarness,
    clientId: string,
    write: {
      readonly pressure: StoragePressureKind;
      readonly mutation: Mutation<unknown> | string;
      readonly args: unknown;
    }
  ) => {
    s.armStoragePressure(clientId, write.pressure);
    try {
      await submit(s, clientId, write.mutation, write.args);
    } finally {
      s.clearStoragePressure(clientId);
    }
  },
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

export const connect = defineAction({
  name: 'connect',
  act: async (s: SyncHarness, clientId: string) => {
    await requireClient(s, clientId).connect();
  },
});

export const disconnect = defineAction({
  name: 'disconnect',
  act: (s: SyncHarness, clientId: string) =>
    requireClient(s, clientId).disconnect(),
});

export const online = defineAction({
  name: 'online',
  act: (s: SyncHarness, clientId: string, value: boolean) => {
    requireClient(s, clientId).online(value);
  },
});

export const foreground = defineAction({
  name: 'foreground',
  act: (s: SyncHarness, clientId: string, value: boolean) => {
    requireClient(s, clientId).foreground(value);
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

export const subscribeAll = defineAction({
  name: 'subscribeAll',
  act: async (
    s: SyncHarness,
    clientId: string,
    queryName: string,
    paramsList: readonly Record<string, unknown>[]
  ) => {
    const client = requireClient(s, clientId);
    const bag = subscriptions(s);
    const opened = paramsList.map((params, i) => {
      const sub = client.subscribe(queryName, params);
      bag.set(`${subscriptionKey(clientId, queryName)}:${String(i)}`, sub);
      return sub;
    });
    await driveToSettled(
      s,
      `subscribeAll:${clientId}:${queryName}`,
      () => Promise.all(opened.map((sub) => sub.ready)),
      SUBSCRIBE_ALL_BUDGET_MS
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

function recordPost(s: SyncHarness, clientId: string, rows: PostRows): void {
  s.runtime.lastPost.delete(clientId);
  void requireClient(s, clientId)
    .postMutations(rows)
    .then(
      (res: {
        ok: boolean;
        verdicts: readonly { mutationId: string; status: string }[];
      }) => {
        s.runtime.lastPost.set(clientId, {
          ok: res.ok,
          verdicts: res.verdicts.map((v) => ({
            mutationId: v.mutationId,
            status: v.status,
          })),
        });
      },
      (e: unknown) => {
        s.runtime.lastPost.set(clientId, {
          ok: false,
          verdicts: [],
          error: e instanceof Error ? e.message : String(e),
        });
      }
    );
}

export const postMutations = defineAction({
  name: 'postMutations',
  act: (s: SyncHarness, clientId: string, rows: PostRows) => {
    recordPost(s, clientId, rows);
  },
});

export const serverReplay = defineAction({
  name: 'serverReplay',
  act: async (s: SyncHarness, actorId: string, rows: PostRows) => {
    const first = rows[0];
    if (first === undefined) return;
    s.server.setAuth({
      actorId,
      deviceId: first.clientId,
      accountId: `acct:${actorId}`,
      isAnon: false,
    });
    const result = await s.server.handlers.handleMutations(rows);
    s.runtime.lastPost.set(actorId, {
      ok: result.ok,
      verdicts: result.verdicts.map((v) => ({
        mutationId: v.mutationId,
        status: v.status,
      })),
    });
  },
});

export const execSql = defineAction({
  name: 'execSql',
  act: async (s: SyncHarness, nodeId: string, statement: string) => {
    const db = nodeId === 'server' ? s.server.db : requireClient(s, nodeId).db;
    await db.run(unsafe(statement));
  },
});

export const runSql = execSql;

export const recoverAll = defineAction({
  name: 'recoverAll',
  act: async (s: SyncHarness) => {
    await prepareClientsForInSync(s);
    resetClockSkews(s);
    await s.recoverAll();
  },
});

export const wakeAll = defineAction({
  name: 'wakeAll',
  act: (s: SyncHarness) => {
    for (const client of s.clients.values()) {
      client.engine.wakeUploads();
      void client.engine.refreshQueries().catch(() => undefined);
    }
  },
});

export const pump = defineAction({
  name: 'pump',
  act: async (s: SyncHarness) => {
    await pumpInSync(s);
  },
});

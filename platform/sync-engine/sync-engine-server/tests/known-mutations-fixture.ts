import { boundedAttemptsAsync } from '@platform/async-shared/bounded-iteration';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import {
  forgetOldestMonths,
  forgetSettledReceipts,
} from '@platform/sync-engine-server/known-mutations';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

export const DAY_MS = 86_400_000;

const verdictsSchema = z.object({
  verdicts: z.array(z.object({ status: z.string() })),
});

export type Change = {
  readonly id: string;
  readonly device: string;
  readonly createdAt: string;
};

type Server = { nowMs: number; isAllowed: boolean; effects: string[] };

const MOST_ROUNDS = 100_000;

function syncApp(db: SqlClientImplEmulatesSqlite, state: Server) {
  let ids = 0;
  const save = defineMutation({
    name: 'save',
    args: z.object({ change: z.string() }),
    async run(_ctx, { change }) {
      if (!state.isAllowed)
        throw new MutationError('not_granted', 'Not allowed.');
      state.effects.push(change);
    },
  });
  const authOf = (request: Request) => ({
    actorId: 'alice',
    deviceId: request.headers.get('x-device') ?? 'phone',
    accountId: 'alice',
    isAnon: false,
  });
  return createSyncApp({
    resolveAuth: async (request) => authOf(request),
    resolveAuthHint: authOf,
    getSql: () => db,
    queries: {},
    mutations: mutationRegistry([save]),
    now: () => state.nowMs,
    createId: () => `id-${++ids}`,
  });
}

function uploadOf({ id, device, createdAt }: Change): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-device': device,
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id,
          name: 'save',
          args: JSON.stringify({ change: id }),
          clientId: device,
          seq: 1,
          createdAt,
          originTraceparent: null,
        },
      ],
    }),
  };
}

function storedBy(db: SqlClientImplEmulatesSqlite) {
  return {
    receipts: async (): Promise<string[]> =>
      (
        await db.query(
          sql<{
            mutation_id: string;
          }>`SELECT mutation_id FROM sync_engine_mutations_applied ORDER BY mutation_id`
        )
      ).map(({ mutation_id }) => mutation_id),
    refusals: async (): Promise<string[]> =>
      (
        await db.query(
          sql<{
            mutation_id: string;
          }>`SELECT mutation_id FROM sync_engine_write_rejections ORDER BY mutation_id`
        )
      ).map(({ mutation_id }) => mutation_id),
    months: () =>
      db.query(
        sql<{
          id: string;
          keys: string;
        }>`SELECT id, keys FROM sync_engine_known_mutations ORDER BY id`
      ),
  };
}

async function clearStored(db: SqlClientImplEmulatesSqlite): Promise<void> {
  await db.run(sql`DELETE FROM sync_engine_mutations_applied`);
  await db.run(sql`DELETE FROM sync_engine_known_mutations`);
  await db.run(sql`DELETE FROM sync_engine_write_rejections`);
  await db.run(sql`DELETE FROM sync_engine_observability_events`);
}

export async function openServerThatForgets(start: string) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  const state: Server = {
    nowMs: Date.parse(start),
    isAllowed: true,
    effects: [],
  };
  const app = syncApp(db, state);
  return {
    db,
    ...storedBy(db),
    effects: () => [...state.effects],
    now: () => state.nowMs,
    at: (moment: string) => {
      state.nowMs = Date.parse(moment);
    },
    wait: (ms: number) => {
      state.nowMs += ms;
    },
    allow: (allowed: boolean) => {
      state.isAllowed = allowed;
    },
    change: (id: string, device = 'phone', clockAheadMs = 0): Change => ({
      id,
      device,
      createdAt: new Date(state.nowMs + clockAheadMs).toISOString(),
    }),
    async send(change: Change): Promise<string | undefined> {
      const response = await app.request(
        'http://example.test/mutations',
        uploadOf(change)
      );
      if (!response.ok) return `HTTP ${response.status}`;
      const { verdicts } = verdictsSchema.parse(await response.json());
      return verdicts[0]?.status;
    },
    async forget(limit = 25): Promise<void> {
      const { nowMs } = state;
      for (const forgets of [forgetSettledReceipts, forgetOldestMonths])
        await boundedAttemptsAsync(MOST_ROUNDS, async () =>
          (await forgets(db, { nowMs, limit })) === limit ? undefined : true
        );
    },
    async reset(moment: string): Promise<void> {
      state.nowMs = Date.parse(moment);
      state.isAllowed = true;
      state.effects = [];
      await clearStored(db);
    },
  };
}

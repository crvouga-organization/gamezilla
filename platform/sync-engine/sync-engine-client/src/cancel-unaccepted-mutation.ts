import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { isServerMutation } from '@platform/sync-engine-shared/mutations-types';
import {
  markMutationsDeleted,
  storeRejection,
} from '@platform/sync-engine-snapshots-client/mutation-status';
import type { TableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import {
  type MutationRegistrySource,
  resolveMutationRegistry,
} from './framework-options';
import type { MutationUploadQueueOptions } from './mutation-upload-queue';

export type CancellationEngine = {
  readonly options: {
    readonly db: SqlClient;
    readonly mutationRegistry: MutationRegistrySource;
    readonly getClientId: () => string;
    readonly now: () => number;
  };
  readonly bus: TableChangeBus;
  readonly uploadQueue: {
    readonly holdBack: (id: string) => (() => void) | null;
  };
  readonly blobs: {
    readonly release: (ids: readonly string[]) => Promise<void>;
  };
};

export type MutationCancellation = 'cancelled' | 'not_cancellable';

type CancelUnacceptedDeps = {
  readonly db: SqlClient;
  readonly bus: TableChangeBus;
  readonly registry: MutationRegistrySource;
  readonly clientId: () => string;
  readonly now: () => number;
  readonly holdBack: (mutationId: string) => (() => void) | null;
  readonly releaseBlobs: (mutationIds: readonly string[]) => Promise<void>;
};

async function withdrawQueuedServerMutation(
  deps: CancelUnacceptedDeps,
  mutationId: string
): Promise<boolean> {
  const at = new Date(deps.now()).toISOString();
  return deps.db.transaction(async (tx) => {
    const [row] = await tx.query(sql<{ name: string }>`
      SELECT name FROM sync_engine_mutations
      WHERE id = ${mutationId} AND client_id = ${deps.clientId()}
        AND deleted_at IS NULL
    `);
    if (row === undefined) return false;
    const registry = await resolveMutationRegistry(deps.registry);
    const mutation = registry[row.name];
    if (mutation === undefined || !isServerMutation(mutation)) return false;
    await markMutationsDeleted(tx, [mutationId], at);
    return true;
  });
}

function pendingChanges(db: SqlClient, clientId: string) {
  return db.query(sql<{ id: string; args: string }>`
    SELECT id, args FROM sync_engine_mutations
    WHERE client_id = ${clientId} AND deleted_at IS NULL
    ORDER BY seq ASC, id ASC
  `);
}

export async function reviewPendingMutations(
  db: SqlClient,
  clientId: string
): Promise<ReadonlyMap<string, string>> {
  const rows = await pendingChanges(db, clientId);
  return new Map(rows.map(({ id, args }) => [id, args]));
}

export function withdrawPendingMutations(
  db: SqlClient,
  clientId: string,
  nowIso: string,
  guard?: {
    readonly check: () => void;
    readonly reviewed?: ReadonlyMap<string, string> | undefined;
  }
): Promise<readonly string[]> {
  return db.transaction(async (tx) => {
    guard?.check();
    const reviewed = guard?.reviewed;
    const rows = await pendingChanges(tx, clientId);
    const ids = rows
      .filter(({ id, args }) => !reviewed || reviewed.get(id) === args)
      .map((row) => row.id);
    guard?.check();
    await markMutationsDeleted(tx, ids, nowIso);
    guard?.check();
    return ids;
  });
}

async function cancelUnacceptedMutation(
  deps: CancelUnacceptedDeps,
  mutationId: string
): Promise<MutationCancellation> {
  const release = deps.holdBack(mutationId);
  if (release === null) return 'not_cancellable';
  try {
    if (!(await withdrawQueuedServerMutation(deps, mutationId)))
      return 'not_cancellable';
    await deps.releaseBlobs([mutationId]);
    deps.bus.emit(['sync_engine_mutations']);
    return 'cancelled';
  } finally {
    release();
  }
}

export function mutationCanceller(
  engine: CancellationEngine
): (mutationId: string) => Promise<MutationCancellation> {
  const deps: CancelUnacceptedDeps = {
    db: engine.options.db,
    bus: engine.bus,
    registry: engine.options.mutationRegistry,
    clientId: engine.options.getClientId,
    now: engine.options.now,
    holdBack: (id) => engine.uploadQueue.holdBack(id),
    releaseBlobs: (ids) => engine.blobs.release(ids),
  };
  return (mutationId) => cancelUnacceptedMutation(deps, mutationId);
}

async function persistStoppedRetry(
  options: Pick<MutationUploadQueueOptions, 'clientId' | 'db'>,
  id: string,
  now: string
): Promise<void> {
  await options.db.run(sql`
    INSERT INTO sync_engine_stopped_retries (id, client_id, created_at, updated_at)
    SELECT id, client_id, ${now}, ${now} FROM sync_engine_mutations
    WHERE id = ${id} AND client_id = ${options.clientId()}
      AND deleted_at IS NULL AND optimistic_writes = 0
    ON CONFLICT (id) DO NOTHING
  `);
}

async function withdrawRetry(
  options: Pick<MutationUploadQueueOptions, 'clientId' | 'bus' | 'db'>,
  id: string,
  now: string
): Promise<void> {
  const client = options.clientId();
  const withdrawn = await options.db.transaction(async (tx) => {
    await tx.run(sql`
      DELETE FROM sync_engine_stopped_retries
      WHERE sync_engine_stopped_retries.id = ${id}
        AND sync_engine_stopped_retries.client_id = ${client}
    `);
    const result = await tx.run(sql`
        UPDATE sync_engine_mutations SET deleted_at = ${now}, updated_at = ${now}
        WHERE id = ${id} AND client_id = ${client} AND deleted_at IS NULL
          AND optimistic_writes = 0
      `);
    if (result.changes === 0) return false;
    await storeRejection(
      tx,
      client,
      {
        mutationId: id,
        status: 'rejected',
        code: 'RETRY_WITHDRAWN',
        acknowledged: true,
        message: 'Retry cancelled.',
      },
      now
    );
    return true;
  });
  if (withdrawn)
    options.bus.emit(['sync_engine_mutations', 'sync_engine_write_rejections']);
}

export class MutationRetries {
  private readonly signals = new Map<string, AbortSignal>();

  constructor(private readonly options: MutationUploadQueueOptions) {}

  async refreshPending(
    pending: readonly { readonly id: string }[]
  ): Promise<boolean> {
    const { db, clientId } = this.options;
    const rows = await db.query(sql<{ id: string; stopped: string | null }>`
      SELECT m.id, s.id AS stopped
      FROM sync_engine_mutations m
      LEFT JOIN sync_engine_stopped_retries s ON s.id = m.id AND s.client_id = m.client_id
      WHERE m.client_id = ${clientId()} AND m.deleted_at IS NULL
        AND m.id IN (${join(pending.map((row) => row.id))})
      ORDER BY m.seq ASC
    `);
    const stopped = rows.filter((row) => row.stopped !== null);
    for (const row of stopped) await this.withdraw(row.id);
    return stopped.length > 0 || rows.length !== pending.length;
  }

  track(id: string, signal: AbortSignal): () => void {
    this.signals.set(id, signal);
    const stopped = () => {
      if (this.signals.get(id) !== signal) return;
      const now = new Date(this.options.now()).toISOString();
      void persistStoppedRetry(this.options, id, now).catch(
        this.options.onError
      );
    };
    if (signal.aborted) stopped();
    else signal.addEventListener('abort', stopped, { once: true });
    return () => {
      signal.removeEventListener('abort', stopped);
      if (this.signals.get(id) === signal) this.signals.delete(id);
    };
  }

  stopped(id: string): boolean {
    return this.signals.get(id)?.aborted === true;
  }

  private async withdraw(id: string): Promise<void> {
    const now = new Date(this.options.now()).toISOString();
    await withdrawRetry(this.options, id, now);
    this.signals.delete(id);
  }

  async withdrawStopped(): Promise<void> {
    for (const [id, signal] of this.signals) {
      if (signal.aborted) await this.withdraw(id);
    }
  }
}

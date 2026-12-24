import sql from '@platform/sql-shared/sql';
import type { OperationWorld } from '@platform/sync-engine-harness/operation-world';
import type { WorldClient } from '@platform/sync-engine-harness/result-world';
import type { OperationOutcome } from '@platform/sync-engine-results-shared/operation-outcome';
import type {
  AnyServerMutation,
  MutationResult,
} from '@platform/sync-engine-shared/mutations-types';
import { createWorldTracker } from './operation-world-fixture';

export const worlds = createWorldTracker();

export async function open(
  options: Parameters<ReturnType<typeof createWorldTracker>['open']>[0] = {}
): Promise<OperationWorld> {
  return worlds.open(options);
}

export function phaseOf<D extends AnyServerMutation>(
  client: WorldClient,
  def: D
): () => OperationOutcome<MutationResult<D>> | null | undefined {
  const watch = client.engine.openOperation(def);
  watch.subscribe(() => undefined);
  return () => watch.getSnapshot();
}

export async function operationCount(world: OperationWorld): Promise<number> {
  const rows = await world.world.server.db.query(
    sql<{ n: number }>`SELECT COUNT(*) AS n FROM sync_engine_operations`
  );
  return Number(rows[0]?.n ?? 0);
}

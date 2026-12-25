import type { NetworkState } from '@platform/device-shared/network-state';
import { originAvailabilityFor } from '@product/app-root-client/origin-availability-for-env';
import { Handles } from '@product/test-ids-shared/handles';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { visible } from '@product/test-world-harness/observations';
import { deviceMemberIdOf } from './identity';

export function connectionMissing(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return visible(s, actorId, [Handles.statusConnectionMissing]);
}

export async function connectionDiagnostics(s: ProductHarness, actor: string) {
  const client = await s.harness.spawnClient(actor);
  let network: NetworkState | null = null;
  const unsubscribe = client.env.network.subscribe((state) => {
    network = state;
  });
  unsubscribe();
  const identity = await deviceMemberIdOf(s, actor);
  const dbName =
    identity === null
      ? null
      : client.env.resolveDatabaseName({ userId: identity });
  const engine =
    dbName === null ? null : client.syncEnginePool.peekReady(dbName);
  const sync = engine?.status.getSnapshot();
  return {
    network,
    origin: originAvailabilityFor(client.env).getSnapshot().phase,
    sync:
      sync === undefined
        ? null
        : {
            online: sync.online,
            connection: sync.connection,
            hasSynced: sync.hasSynced,
          },
  };
}

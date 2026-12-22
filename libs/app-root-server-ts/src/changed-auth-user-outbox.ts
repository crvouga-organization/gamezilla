import { requireRequestStore } from '@libs/app-root-shared-ts/request-scope';
import {
  changedAuthUser,
  recordChangedAuthUser,
} from '@libs/auth-server-ts/changed-auth-user-consumer';
import type { AfterUserChangeCommitted } from '@pkgs/auth-root-shared-ts/auth-provider-module';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { createMonotonicCheckpoint } from '@pkgs/sync-engine-shared-ts/commit-checkpoint';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { withFreshOutboxConnectionRetry } from './outbox-connection-retry';
import {
  drainAndNotifyOutbox,
  prepareOutboxConsumers,
  requestOutboxRegistry,
} from './outbox-drain';

export function changedAuthUserOutbox(ports: {
  readonly outboxConsumers: OutboxConsumerRegistry;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly nextCheckpoint?: () => string;
}) {
  const nextCheckpoint =
    ports.nextCheckpoint ?? createMonotonicCheckpoint(ports.clock.now).next;
  return async (
    externalUserId: string,
    tx: SqlTx
  ): Promise<AfterUserChangeCommitted> => {
    const eventId = await recordChangedAuthUser(tx, ports, externalUserId);
    return async () => {
      await prepareOutboxConsumers([changedAuthUser.type]);
      const store = requireRequestStore();
      const consumerRegistry = requestOutboxRegistry(ports.outboxConsumers);
      await withFreshOutboxConnectionRetry({
        openFreshSqlClient: store.openFreshSqlClient,
        run: async (freshDb, onLeaseReleaseFailed) => {
          await drainAndNotifyOutbox({
            db: freshDb ?? store.sqlClient,
            clock: store.clock,
            createId: store.createId,
            objectStore: store.objectStore,
            consumerRegistry,
            eventIds: [eventId],
            nextCheckpoint,
            onLeaseReleaseFailed,
          });
        },
      });
    };
  };
}

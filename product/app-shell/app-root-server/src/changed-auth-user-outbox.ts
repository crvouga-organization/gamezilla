import type { Clock } from '@platform/clock-shared/types';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { AfterUserChangeCommitted } from '@platform/sign-in-shared/auth-provider-module';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { createMonotonicCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { requireRequestStore } from '@product/app-root-shared/request-scope';
import {
  changedAuthUser,
  recordChangedAuthUser,
} from '@product/auth-server/changed-auth-user-consumer';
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

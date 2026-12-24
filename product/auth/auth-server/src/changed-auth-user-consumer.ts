import type { AuthRevocationPublisher } from '@product/auth-shared/account-privacy';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import type { Clock } from '@platform/clock-shared/types';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { ChangedAuthUserResync } from './changed-auth-user-resync';

export type ChangedAuthUser = { readonly externalId: string };

export const changedAuthUser = createMessageNamespace('auth')(
  'changed-auth-user',
  (p): p is ChangedAuthUser =>
    isPlainRecord(p) && typeof p['externalId'] === 'string'
);

export async function recordChangedAuthUser(
  tx: SqlTx,
  ports: { readonly clock: Clock; readonly createId: CreateId },
  externalId: string
): Promise<string> {
  const eventId = ports.createId();
  await new Outbox({
    tx,
    env: {
      now: () => new Date(ports.clock.now()),
      createId: ports.createId,
    },
  }).send({ id: eventId, message: changedAuthUser({ externalId }) });
  return eventId;
}

export function registerChangedAuthUserConsumer(
  registry: OutboxConsumerRegistry,
  auth: AuthServerPort,
  options?: { readonly revocationPublisher?: AuthRevocationPublisher | null }
): void {
  registry.register({
    id: 'auth-resync-changed-user',
    on: changedAuthUser,
    handler: async (ctx, payload) => {
      const accountId = await new ChangedAuthUserResync(
        ctx.tx,
        auth,
        {
          now: ctx.clock.now,
          createId: ctx.createId,
        },
        options?.revocationPublisher
      ).resync(payload.externalId);
      return { notifyUserIds: accountId === null ? [] : [accountId] };
    },
  });
}

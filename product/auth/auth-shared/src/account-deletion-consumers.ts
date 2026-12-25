import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { AuthServerPort } from '@platform/sign-in-shared/auth-server-port';
import { bearerAccountCache, deletedIdentity } from './account-privacy';

export function registerAccountDeletionConsumers(
  registry: OutboxConsumerRegistry,
  auth: AuthServerPort
): void {
  registry.register({
    id: 'auth-delete-identity',
    on: deletedIdentity,
    ...(auth.erasableTables === undefined
      ? {}
      : { erases: auth.erasableTables }),
    handler: async (ctx, payload) => {
      await auth.deleteUser(payload.externalId, ctx.tx);
      bearerAccountCache.invalidateExternalUser(payload.externalId);
    },
  });
}

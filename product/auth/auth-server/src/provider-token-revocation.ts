import { assert } from '@platform/assert-shared/singleton';
import type {
  AuthProvider,
  ReleasedProviderToken,
} from '@platform/sign-in-shared/auth-provider-module';
import { OAUTH_PROVIDER_IDS } from '@platform/sign-in-shared/sign-in-method';
import type { Clock } from '@platform/clock-shared/types';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import {
  defineOutboxConsumer,
  type OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import { Outbox } from '@platform/outbox-shared/outbox';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';

const releasedProviderToken = createMessageNamespace('auth')(
  'released-provider-token',
  (p): p is ReleasedProviderToken =>
    isPlainRecord(p) &&
    typeof p['refreshToken'] === 'string' &&
    p['refreshToken'].length > 0 &&
    OAUTH_PROVIDER_IDS.some((id) => id === p['provider'])
);

class ProviderTokenUnrevokedError extends Error {
  constructor(provider: string) {
    assert.nonEmptyString(provider, 'provider name must be non-empty');
    super(`${provider} could not be reached to revoke a released token`);
    this.name = 'ProviderTokenUnrevokedError';
  }
}

export function recordReleasedProviderToken(ports: {
  readonly clock: Clock;
  readonly createId: CreateId;
}) {
  return async (released: ReleasedProviderToken, tx: SqlTx): Promise<void> => {
    await new Outbox({
      tx,
      env: {
        now: () => new Date(ports.clock.now()),
        createId: ports.createId,
      },
    }).send({
      id: ports.createId(),
      message: releasedProviderToken(released),
    });
  };
}

export function registerProviderTokenRevocationConsumer(
  registry: OutboxConsumerRegistry,
  auth: Pick<AuthProvider, 'revokeProviderToken'>
): void {
  registry.register(
    defineOutboxConsumer({
      id: 'auth-revoke-released-provider-token',
      delivery: 'background',
      on: releasedProviderToken,
      prepare: async (_ctx, released) => {
        const outcome = await auth.revokeProviderToken(released);
        if (outcome === 'unavailable')
          throw new ProviderTokenUnrevokedError(released.provider);
      },
      handler: async () => {},
    })
  );
}

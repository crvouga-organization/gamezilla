import type { useClientConfig } from '@product/app-config-client/use-client-config';
import { useSignInState } from '@product/auth-client/access-facts';
import { useMyId } from '@product/auth-client/use-current-user';
import type {
  AccessInputs,
  SubscriptionRow,
} from '@product/permissions-shared/access-facts';
import {
  accessFactsChangeAtMs,
  governingSubscription,
  resolveAccessFacts,
} from '@product/permissions-shared/access-facts';
import { createTimedValue } from '@platform/clock-client/solid';
import type { Facts } from '@platform/permissions-shared/facts';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { createMemo } from 'solid-js';

function sameFacts(a: Facts, b: Facts): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k])
  );
}

export function useAccessFacts(
  clientConfig: ReturnType<typeof useClientConfig>
) {
  const myId = useMyId();
  const { config } = clientConfig;
  const signedIn = useSignInState();
  const engine = useSyncEngine();
  const confirmedAtMs = createMemo(() => engine.status().lastSyncedAtMs);
  const subscription = createQuery(
    () => sql<SubscriptionRow>`
    SELECT status, current_period_end, cancel_at_period_end, confirmed_at
    FROM billing_subscriptions
    WHERE account_id = ${myId()} AND deleted_at IS NULL
    ORDER BY updated_at DESC, id ASC
    LIMIT 50
  `
  );
  const inputs = createTimedValue(
    (nowMs): AccessInputs => ({
      signedIn: signedIn() === true,
      accountId: signedIn() ? myId() : null,
      subscription: governingSubscription(subscription.rows()),
      nowMs,
      graceMs: config().billing_grace_period_ms,
      confirmedAtMs: confirmedAtMs(),
      billingEnabled: config().billing_enabled,
    }),
    accessFactsChangeAtMs
  );
  const value = createMemo(() => resolveAccessFacts(inputs()), {
    equals: sameFacts,
  });
  return {
    value,
    isLoading: () =>
      signedIn() === null ||
      subscription.isLoading() ||
      clientConfig.isLoading(),
  };
}

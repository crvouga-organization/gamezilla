import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { Accessor } from 'solid-js';
import type { BillingView } from './billing-view-model';
import { refreshSubscription } from './refresh-subscription';
import { useRefreshSubscription } from './use-billing-operations';

export function useProviderSubscriptionCheck(
  view: Accessor<BillingView>
): () => Promise<boolean> {
  const ask = useRefreshSubscription();
  const engine = useSyncEngine();
  const check = (): Promise<boolean> =>
    refreshSubscription({
      ask,
      refresh: () => void engine.refreshQueries('changed'),
    });
  createSteadyEffect(
    () => view().askProvider,
    (asks) => {
      if (asks) void check();
    }
  );
  return check;
}

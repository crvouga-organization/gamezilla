import type { QuerySubscription } from './subscription-runtime';
import type {
  SubscribeQueriesHandle,
  SyncEngineQuerySubscriptionSpec,
} from './sync-engine-port';

type SubscribeQueryFn = (
  queryName: string,
  parameters: Readonly<Record<string, unknown>>
) => QuerySubscription;

export function createSubscribeQueries(
  subscribeQuery: SubscribeQueryFn
): (
  specs: readonly SyncEngineQuerySubscriptionSpec[]
) => SubscribeQueriesHandle {
  return (specs) => {
    const live: QuerySubscription[] = [];
    const release = () => {
      for (const sub of live.splice(0)) sub.unsubscribe();
    };
    let cancel = (): void => undefined;
    const ready = new Promise<boolean>((resolve, reject) => {
      cancel = () => resolve(false);
      for (const spec of specs)
        live.push(subscribeQuery(spec.name, spec.params));
      if (live.length === 0) {
        resolve(true);
        return;
      }
      void Promise.all(live.map((sub) => sub.waitForFirstSync())).then(
        () => resolve(true),
        reject
      );
    });
    return {
      ready,
      unsubscribe: () => {
        cancel();
        release();
      },
    };
  };
}

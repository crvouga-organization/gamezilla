import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { profilesByIds } from '@product/profile-shared/profiles-by-ids-query';
import { render } from '@solidjs/testing-library';
import { type Accessor, For } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';

type ProfileSubscription = {
  readonly ids: readonly string[];
  readonly params: Readonly<Record<string, unknown>>;
  readonly asksAgain: boolean;
  closed: boolean;
};

export function subscriptionEngine() {
  const subscriptions: ProfileSubscription[] = [];
  const engine = fakeSyncEngine({
    watch: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
    subscribeQuery: (
      name: string,
      params: Readonly<Record<string, unknown>>,
      options?: { readonly asksAgain?: boolean }
    ) => {
      if (name !== profilesByIds.name)
        throw new Error('Unexpected profile query');
      const ids = params['ids'];
      if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
        throw new Error('Expected profile identifiers');
      }
      const subscription = {
        ids,
        params,
        closed: false,
        asksAgain: options?.asksAgain === true,
      };
      subscriptions.push(subscription);
      return {
        unsubscribe: () => {
          subscription.closed = true;
        },
        waitForFirstSync: () => Promise.resolve(),
      };
    },
  });
  return { engine, subscriptions };
}

function ProfileSubscriptions(props: {
  readonly ids: Accessor<readonly string[]>;
}) {
  useSyncedProfiles(props.ids);
  return null;
}

export function mountProfileSubscriptions(
  ids: Accessor<readonly string[]>,
  mode: 'single' | 'per-row' = 'single'
) {
  const probe = subscriptionEngine();
  const view = render(() => (
    <SyncEngineProvider value={probe.engine}>
      {mode === 'per-row' ? (
        <For each={ids()}>
          {(id) => <ProfileSubscriptions ids={() => [id]} />}
        </For>
      ) : (
        <ProfileSubscriptions ids={ids} />
      )}
    </SyncEngineProvider>
  ));
  return {
    subscriptions: probe.subscriptions,
    activeIds: () =>
      probe.subscriptions
        .filter((subscription) => !subscription.closed)
        .flatMap((subscription) => subscription.ids)
        .sort(),
    unmount: view.unmount,
  };
}

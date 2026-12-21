import type { ClientEnv } from '@libs/app-env-client-ts/client-env';
import {
  type Client,
  type ClientAppProps,
  createClient,
} from './create-client';
import { CLIENT_CONFIG_SUB } from '@libs/app-config-shared-ts/sub';
import { AUTH_SUB } from '@libs/auth-shared-ts/sub';
import { BILLING_SUB } from '@libs/billing-shared-ts/sub';
import { FRIENDS_SUB } from '@libs/friends-shared-ts/sub';
import { NOTIFICATIONS_SUB } from '@libs/notifications-shared-ts/sub';
import { PERMISSIONS_SUB } from '@libs/permissions-shared-ts/sub';
import { PROFILE_SUB } from '@libs/profile-shared-ts/sub';
import { SPACES_SUB } from '@libs/spaces-shared-ts/sub';
import { defineSubClient, type SubClient } from '@libs/sub-client-ts/client';
import { composeSubs } from '@libs/sub-shared-ts/compose';
import { ClockProvider, useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { createSeededCreateId } from '@pkgs/uuid-shared-ts/seeded-create-id';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
import { memoryHistory } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, onSettled, Show } from 'solid-js';
import { appExampleEnv } from './app-env.example';
import { type Seed, signInAsAvery } from './app-people.example';
import { createHarnessServerFetch, type ServerAnswers } from './app-server.example';

/** Every sub but the games, which only a game registry may compose. */
const EXAMPLE_APP = composeSubs([
  AUTH_SUB,
  PROFILE_SUB,
  CLIENT_CONFIG_SUB,
  SPACES_SUB,
  FRIENDS_SUB,
  NOTIFICATIONS_SUB,
  BILLING_SUB,
  PERMISSIONS_SUB,
]);

const SERVER_URL = 'https://example-api.invalid';

export type AppStoryProps = {
  /** The address the app opens at. */
  readonly path: string;
  /** Avery's session is on this device; otherwise it is a first visit. */
  readonly signedIn?: boolean | undefined;
  /** What this device has already synced. */
  readonly data?: readonly Seed[] | undefined;
  readonly answers?: ServerAnswers | undefined;
  readonly env?: ((env: ClientEnv) => Partial<ClientEnv>) | undefined;
  /** The screens this app has besides its own shell. */
  readonly subs: readonly SubClient[];
  readonly host?: ClientAppProps['host'];
};

function syncedData(seeds: readonly Seed[]): SubClient {
  function SyncedData(props: { readonly children: JSX.Element }): JSX.Element {
    const engine = useSyncEngine();
    const clock = useClock();
    const [ready, setReady] = createSignal(false);
    onSettled(() => {
      void (async () => {
        for (const seed of seeds) await seed(engine.db, clock.now());
        setReady(true);
      })();
    });
    return <Show when={ready()}>{props.children}</Show>;
  }
  return defineSubClient({
    name: 'synced-data',
    routes: [],
    session: SyncedData,
  });
}

/** The product shell on one in-memory device, at the screen a person is on. */
export function AppStory(props: AppStoryProps): JSX.Element {
  const clock = useClock();
  const timers = useTimers();
  const random = createSeededRng(1n).random;
  const device = appExampleEnv({
    clock,
    timers,
    random,
    createId: createSeededCreateId(random),
    seed: 1n,
    serverUrl: SERVER_URL,
    server: createHarnessServerFetch(SERVER_URL, props.answers).fetch,
  });
  const env = {
    ...device.env,
    ...props.env?.(device.env),
  };
  const history = memoryHistory();
  const [client, setClient] = createSignal<Client | null>(null);
  let opened: Client | null = null;
  onSettled(() => {
    void (async () => {
      if (props.signedIn === true)
        await signInAsAvery(env.secureStorage, clock.now());
      history.set({ value: props.path });
      opened = createClient(env, {
        subs: [syncedData(props.data ?? []), ...props.subs],
        loadApp: () => Promise.resolve(EXAMPLE_APP),
      });
      setClient(opened);
    })();
  });
  onCleanup(() => {
    void opened?.close().then(() => device.dispose());
  });
  return (
    <ClockProvider clock={clock} timers={timers} frame={env.frame}>
      <Show when={client()} keyed>
        {(app) => <app.App embedded history={history} host={props.host} />}
      </Show>
    </ClockProvider>
  );
}

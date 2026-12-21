import type { ClientEnv } from '@libs/app-env-client-ts/client-env';
import {
  type Client,
  type ClientAppProps,
  createClient,
} from '@libs/app-root-client-ts/create-client';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import { defineSubClient, type SubClient } from '@libs/sub-client-ts/client';
import {
  ClockProvider,
  useClock,
  useTimers,
} from '@pkgs/clock-client-ts/solid';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { createSeededCreateId } from '@pkgs/uuid-shared-ts/seeded-create-id';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
import { memoryHistory } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, onSettled, Show, untrack } from 'solid-js';
import { appExampleEnv } from './app-env.example';
import { AppHost } from './app-host';
import { type ExampleRoom, exampleRoomTransport } from './app-room.example';
import { type Seed, signInAsAvery } from './app-seeds.example';
import {
  createHarnessServerFetch,
  type ServerAnswers,
} from './app-server.example';
import { APP_SUB_CLIENTS } from './app-sub-clients';

const SERVER_URL = 'https://example-api.invalid';

export type AppStoryProps = {
  readonly path: string;
  readonly withSession?: boolean | undefined;
  readonly data?: readonly Seed[] | undefined;
  readonly answers?: ServerAnswers | undefined;
  readonly rooms?: readonly ExampleRoom[] | undefined;
  readonly env?: ((env: ClientEnv) => Partial<ClientEnv>) | undefined;
  readonly subs?: readonly SubClient[] | undefined;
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

export function AppStory(props: {
  readonly scene: AppStoryProps;
}): JSX.Element {
  const scene = untrack(() => props.scene);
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
    server: createHarnessServerFetch(SERVER_URL, scene.answers).fetch,
  });
  const env = {
    ...device.env,
    room: exampleRoomTransport(scene.rooms ?? [], device.env),
    ...scene.env?.(device.env),
  };
  const history = memoryHistory();
  const [client, setClient] = createSignal<Client | null>(null);
  let opened: Client | null = null;
  onSettled(() => {
    void (async () => {
      if (scene.withSession === true)
        await signInAsAvery(env.secureStorage, clock.now());
      history.set({ value: scene.path });
      opened = createClient(env, {
        subs: [
          syncedData(scene.data ?? []),
          ...(scene.subs ?? APP_SUB_CLIENTS),
        ],
        loadApp: () => Promise.resolve(APP),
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
        {(app) => <AppHost app={app} history={history} host={scene.host} />}
      </Show>
    </ClockProvider>
  );
}

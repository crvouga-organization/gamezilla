import type { ClientEnv } from '@libs/app-env-client-ts/client-env';
import { defineSubClient, type SubClient } from '@libs/sub-client-ts/client';
import type { ComposedSubs } from '@libs/sub-shared-ts/compose';
import {
  ClockProvider,
  useClock,
  useTimers,
} from '@pkgs/clock-client-ts/solid';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { createSeededCreateId } from '@pkgs/uuid-shared-ts/seeded-create-id';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
import { memoryHistory } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, onSettled, Show } from 'solid-js';
import { appExampleEnv } from './app-env.example';
import {
  createHarnessServerFetch,
  type ServerAnswers,
} from './app-server.example';
import { exampleAuthClient, storeExampleSession } from './app-session.example';
import {
  type Client,
  type ClientAppProps,
  createClient,
} from './create-client';

const SERVER_URL = 'https://example-api.invalid';

type Seed = (db: SqlClient, now: number) => Promise<void>;

export type AppStoryProps = {
  readonly path: string;
  readonly app: ComposedSubs;
  readonly subs: readonly SubClient[];
  readonly visitor?: 'guest' | 'account' | undefined;
  readonly synced?: readonly Seed[] | undefined;
  readonly answers?: ServerAnswers | undefined;
  readonly env?: ((env: ClientEnv) => Partial<ClientEnv>) | undefined;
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
    authClient: () => () =>
      exampleAuthClient(props.visitor ?? 'account', clock.now()),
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
      if (props.visitor !== 'guest')
        await storeExampleSession(env.secureStorage, clock.now());
      history.set({ value: props.path });
      opened = createClient(env, {
        subs: [syncedData(props.synced ?? []), ...props.subs],
        loadApp: () => Promise.resolve(props.app),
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

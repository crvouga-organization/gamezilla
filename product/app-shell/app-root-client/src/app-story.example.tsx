import {
  ClockProvider,
  useClock,
  useTimers,
} from '@platform/clock-client/solid';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { createSeededCreateId } from '@platform/uuid-shared/seeded-create-id';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';
import type { ClientEnv } from '@product/app-env-client/client-env';
import {
  defineSubClient,
  type SubClient,
} from '@product/app-module-client/client';
import type { ComposedSubs } from '@product/app-module-shared/compose';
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
    server: createHarnessServerFetch(
      SERVER_URL,
      () => clock.now(),
      props.answers
    ).fetch,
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

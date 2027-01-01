import type { ReleasedAnswers } from '@platform/sync-engine-results-shared/released-answers';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import type { AppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import type { SubClient } from '@product/app-module-client/client';
import { composeSubClients } from '@product/app-module-client/compose-client';
import {
  createRouter,
  type MemoryHistoryAdapter,
  type RouteDefinition,
  type RouterHistory,
} from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { type Component, untrack } from 'solid-js';
import type { AppComposition, LoadComposedSubs } from './app-subs-context';
import { AppCompositionProvider } from './app-subs-context';
import {
  type AppHostCapabilities,
  BROWSER_APP_HOST,
  EMBEDDED_APP_HOST,
  mergeAppHost,
} from './embedded-app-context';
import { createEmbeddedHistory } from './embedded-history';
import { createOfflineClientEnv } from './offline-client-env';
import type { OfflineNetworkController } from './offline-network-controller';
import { OfflinePreferenceProvider } from './offline-preference';
import { ProductApp } from './product-app';
import { buildRouteTable } from './route-table';
import { buildAppRoutes } from './routes';
import { wallCreateId } from './wall-io';

export { deferredModule } from '@platform/async-shared/deferred';

type EmbeddedHistory = Pick<
  MemoryHistoryAdapter,
  'get' | 'set' | 'go' | 'listen'
>;

export type ClientAppProps = {
  readonly embedded?: boolean | undefined;
  readonly host?: Partial<AppHostCapabilities> | undefined;
  readonly history?: EmbeddedHistory | undefined;
};

export type Client = {
  readonly env: ClientEnv;
  readonly syncEnginePool: AppSyncEnginePool;
  readonly App: Component<ClientAppProps>;
  close(): Promise<void>;
};

type CreateClientOptions = {
  readonly poolGlobalKey?: string | undefined;
  readonly offlineController?: OfflineNetworkController | undefined;
};

export type CreateClientArgs = CreateClientOptions & {
  readonly subs: readonly SubClient[];
  readonly loadApp: LoadComposedSubs;
  readonly releasedAnswers?:
    | ((env: ClientEnv) => ReleasedAnswers | undefined)
    | undefined;
};

function embeddedRouterHistory(
  history: EmbeddedHistory & RouterHistory
): RouterHistory {
  return {
    get: history.get,
    set: history.set,
    init: history.listen,
    utils: { ...history.utils, go: history.go },
  };
}

function createAppRouter(
  routes: RouteDefinition[],
  history: EmbeddedHistory | undefined,
  embedded: boolean
) {
  if (!embedded) {
    return createRouter({ routes, scrollRestoration: false });
  }
  return createRouter({
    routes,
    history: embeddedRouterHistory(history ?? createEmbeddedHistory()),
  });
}

export function createClient(env: ClientEnv, args: CreateClientArgs): Client {
  const network = createOfflineClientEnv(env, args.offlineController);
  const syncEnginePool = createAppSyncEnginePool({
    useAppReplay:
      env.createId === wallCreateId &&
      'shipped' in env.moderation.current &&
      env.moderation.current.shipped === true,
    loadMutations: async () => await (await args.loadApp()).mutations(),
    ...(args.poolGlobalKey === undefined
      ? {}
      : { globalKey: args.poolGlobalKey }),
  });
  const composition: AppComposition = {
    clients: composeSubClients(args.subs),
    loadApp: args.loadApp,
    releasedAnswers: args.releasedAnswers?.(network.env),
  };
  const routes = buildAppRoutes(buildRouteTable(composition.clients.routes));
  const App = (props: ClientAppProps): JSX.Element => {
    const { embedded, host, history } = untrack(() => ({
      embedded: props.embedded === true,
      host: mergeAppHost(
        props.embedded === true ? EMBEDDED_APP_HOST : BROWSER_APP_HOST,
        props.host
      ),
      history: props.history,
    }));
    const Router = createAppRouter(routes, history, !host.documentHistory);
    return (
      <OfflinePreferenceProvider controller={network.offline}>
        <ClientEnvProvider env={network.env} syncEnginePool={syncEnginePool}>
          <AppCompositionProvider value={composition}>
            <Router>
              {(route) => (
                <ProductApp embedded={embedded} host={host}>
                  {route.children}
                </ProductApp>
              )}
            </Router>
          </AppCompositionProvider>
        </ClientEnvProvider>
      </OfflinePreferenceProvider>
    );
  };
  return {
    env: network.env,
    syncEnginePool,
    App,
    close: () => syncEnginePool.releaseAll(),
  };
}

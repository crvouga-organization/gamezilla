import { ClockProvider } from '@platform/clock-client/solid';
import type { HttpClient } from '@platform/http-client-shared/types';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import { ExternalUrlProvider } from '@platform/ui-semantic-client/semantic-navigation';
import { IdProvider } from '@platform/uuid-client/solid';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import type { JSX } from '@solidjs/web';
import { createContext, untrack, useContext } from 'solid-js';

import type { ClientEnv } from './client-env';
import type { AppSyncEnginePool } from './sync-engine-pool';

const EnvContext = createContext<ClientEnv | null>(null);
const PoolContext = createContext<AppSyncEnginePool>();

export type ClientEnvProviderProps = {
  readonly env: ClientEnv;
  readonly syncEnginePool: AppSyncEnginePool;
  readonly children: JSX.Element;
};

export function ClientEnvProvider(props: ClientEnvProviderProps): JSX.Element {
  const env = untrack(() => props.env);
  const pool = untrack(() => props.syncEnginePool);
  const http: HttpClient = { fetch: env.server };
  const visibility = {
    isVisible: () => env.lifecycle.isForeground(),
    subscribe: (onChange: () => void) =>
      env.lifecycle.subscribe((event) => {
        if (event === 'foreground' || event === 'background') onChange();
      }),
  };
  return (
    <EnvContext value={env}>
      <PoolContext value={pool}>
        <ClockProvider
          clock={env.clock}
          timers={env.timers}
          frame={env.frame}
          visibility={visibility}
        >
          <HttpClientProvider value={http}>
            <ExternalUrlProvider value={env.openExternalUrl}>
              <IdProvider createId={env.createId} random={env.random}>
                <ModerationProvider rules={env.moderation}>
                  {props.children}
                </ModerationProvider>
              </IdProvider>
            </ExternalUrlProvider>
          </HttpClientProvider>
        </ClockProvider>
      </PoolContext>
    </EnvContext>
  );
}

export function useClientEnv(): ClientEnv {
  const env = useContext(EnvContext);
  if (env === null) {
    throw new Error(
      'useClientEnv: ClientEnvProvider missing — wrap the tree with createClient'
    );
  }
  return env;
}

export function useOptionalClientEnv(): ClientEnv | undefined {
  return useContext(EnvContext) ?? undefined;
}

export function useSyncEnginePool(): AppSyncEnginePool {
  return useContext(PoolContext);
}

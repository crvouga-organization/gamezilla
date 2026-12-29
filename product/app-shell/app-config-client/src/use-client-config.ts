import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import {
  resolveScreenQueryOpening,
  ScreenQueryOpening,
} from '@platform/sync-engine-snapshots-client/screen-query-opening';
import type {
  ClientConfigDbRow,
  ClientRuntimeConfig,
} from '@product/app-config-shared/parse-client-config';
import {
  DEFAULT_CLIENT_RUNTIME_CONFIG,
  parseClientConfigRows,
} from '@product/app-config-shared/parse-client-config';
import {
  type Accessor,
  createContext,
  createMemo,
  untrack,
  useContext,
} from 'solid-js';
import { clientConfigRowsQuery } from './client-config-queries';

type ClientConfigState = {
  readonly config: Accessor<ClientRuntimeConfig>;
  readonly rows: Accessor<readonly ClientConfigDbRow[]>;
  readonly isLoading: Accessor<boolean>;
};

export const ClientConfigContext = createContext<{
  readonly engine: SyncEngine;
  readonly state: ClientConfigState;
} | null>(null);

export function useClientConfig(): ClientConfigState {
  const shared = useContext(ClientConfigContext);
  if (shared !== null && shared.engine === useSyncEngineInstance()) {
    const timers = resolveScreenQueryOpening(useContext(ScreenQueryOpening));
    const needsOpeningWait = timers !== null && untrack(shared.state.isLoading);
    if (!needsOpeningWait) return shared.state;
  }
  const query = createQuery(clientConfigRowsQuery);
  const config = createMemo(() =>
    query.rows().length === 0
      ? DEFAULT_CLIENT_RUNTIME_CONFIG
      : parseClientConfigRows(query.rows())
  );
  return {
    config,
    rows: query.rows,
    isLoading: query.isLoading,
  };
}

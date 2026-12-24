import type { SessionAuth } from '@product/auth-shared/session-middleware';
import { assert } from '@platform/assert-shared/singleton';
import { AsyncLocalStorage } from '@platform/async-local-shared/async-local-storage';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import type { Kv } from '@platform/kv-shared/interface';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';

export type ApiRequestAsyncStore = {
  readonly sqlClient: SqlClient;
  readonly objectStore: ObjectStore;
  readonly sessionAuth: SessionAuth;
  readonly kv: Kv;
  readonly secretStore: SecretStore;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly http: HttpClient;
  readonly createId: CreateId;
  readonly pubsub?: PubSub | undefined;
  readonly afterResponse?: ((work: () => Promise<void>) => void) | undefined;
  readonly openFreshSqlClient?: (() => Promise<SqlClient>) | undefined;
};

export const apiRequestAsyncLocalStorage =
  new AsyncLocalStorage<ApiRequestAsyncStore>();

export function requireRequestStore(): ApiRequestAsyncStore {
  const store = apiRequestAsyncLocalStorage.getStore();
  assert.defined(store, 'request store missing');
  return store;
}

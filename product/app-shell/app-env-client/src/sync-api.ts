import type { ConfigService } from '@product/auth-shared/config-service-types';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { MutationUploadRow } from '@platform/sync-engine-client/mutation-upload-queue';
import type { QueryRequest } from '@platform/sync-engine-client/subscription-runtime';
import type {
  GetFreshAuthToken,
  SyncClientAuth,
  SyncHttpFetch,
} from '@platform/sync-engine-client/sync-http-client';
import {
  createSyncHttpClient,
  SyncApiAuthError,
} from '@platform/sync-engine-client/sync-http-client';
import type { BlobTransport } from '@platform/sync-engine-results-shared/blob-wire';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
export type SyncApiFetch = SyncHttpFetch;

function httpClient(args: {
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
}) {
  return createSyncHttpClient({
    getBaseUrl: () => args.config.getApiUrl(),
    fetchFn: args.fetchFn,
    auth: args.auth,
    getFreshAuthToken: args.getFreshAuthToken,
    now: args.clock.now,
    timers: args.timers,
  });
}

export async function postAppQueries(args: {
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly requests: readonly QueryRequest[];
}): Promise<readonly QueryResponse[]> {
  return httpClient(args).postQueries(args.requests);
}

function sentOnlyByOwner(args: {
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly userId: string;
}): SyncApiFetch {
  return (input, init) =>
    args.auth.getAccountId() === args.userId
      ? args.fetchFn(input, init)
      : Promise.reject(new SyncApiAuthError('expired'));
}

export async function postMutationBatch(args: {
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly userId: string;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly mutations: readonly MutationUploadRow[];
}): Promise<unknown> {
  return httpClient({ ...args, fetchFn: sentOnlyByOwner(args) }).postMutations(
    args.mutations
  );
}

type PrimeArgs = {
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
};

export function primeAppReads(args: PrimeArgs): Promise<void> {
  return httpClient(args).primeReads();
}

export function primeAppWrites(args: PrimeArgs): Promise<void> {
  return httpClient(args).primeWrites();
}

export function appBlobTransport(args: {
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
}): BlobTransport {
  return httpClient(args).blobs;
}

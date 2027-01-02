import type { Clock, Timers } from '@platform/clock-shared/types';
import type { PubSubMux } from '@platform/pubsub-shared/interface';
import type { MutationUploadRow } from '@platform/sync-engine-client/mutation-upload-queue';
import {
  postWithdrawal,
  type WithdrawalRequest,
} from '@platform/sync-engine-client/post-withdrawal';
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
import { RESERVE_OPPONENT_SEARCH } from '@product/app-root-shared/live-requests';
import type { ConfigService } from '@product/auth-shared/config-service-types';
export type SyncApiFetch = SyncHttpFetch;

const RESERVATION_MUTATIONS = new Set([
  'preparedOpponentSearch@v1',
  'stopFindingChessOpponent',
  'takeControlAndStopOpponentSearch@v1',
  'withdrawPreparedOpponentSearch@v1',
]);

function httpClient(args: {
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly getMux?: (() => PubSubMux | null | undefined) | undefined;
  readonly onAuthHttpStatus?:
    | ((status: number, accountId?: string) => void)
    | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
}) {
  return createSyncHttpClient({
    getBaseUrl: () => args.config.getApiUrl(),
    fetchFn: args.fetchFn,
    auth: args.auth,
    getFreshAuthToken: args.getFreshAuthToken,
    getMux: args.getMux,
    onAuthHttpStatus: args.onAuthHttpStatus,
    now: args.clock.now,
    timers: args.timers,
  });
}

export async function postAppQueries(args: {
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly getMux?: (() => PubSubMux | null | undefined) | undefined;
  readonly onAuthHttpStatus?:
    | ((status: number, accountId?: string) => void)
    | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly requests: readonly QueryRequest[];
}) {
  return httpClient(args).postQueries(args.requests);
}

type MutationTransport = {
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly userId: string;
  readonly waitUntilAvailable?:
    | ((signal: AbortSignal) => Promise<void>)
    | undefined;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly getMux?: (() => PubSubMux | null | undefined) | undefined;
  readonly supportsLiveRequest?: ((name: string) => boolean) | undefined;
  readonly onAuthHttpStatus?:
    | ((status: number, accountId?: string) => void)
    | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
};

export async function postAppWithdrawal(
  args: MutationTransport,
  request: WithdrawalRequest,
  signal: AbortSignal
) {
  if (args.auth.getAccountId() !== args.userId)
    throw new SyncApiAuthError('expired');
  return postWithdrawal(
    {
      getBaseUrl: () => args.config.getApiUrl(),
      auth: args.auth,
      waitUntilAvailable: args.waitUntilAvailable,
      fetchFn: args.fetchFn,
      getFreshAuthToken: args.getFreshAuthToken,
      onAuthHttpStatus: args.onAuthHttpStatus,
      now: args.clock.now,
      timers: args.timers,
    },
    request,
    signal
  );
}

export async function postMutationBatch(
  args: MutationTransport & {
    readonly mutations: readonly MutationUploadRow[];
    readonly signal?: AbortSignal | null | undefined;
  }
): Promise<unknown> {
  const requireOwner = () => {
    if (args.auth.getAccountId() !== args.userId)
      throw new SyncApiAuthError('expired');
  };
  requireOwner();
  return httpClient({
    ...args,
    getMux: () => {
      requireOwner();
      const mux = args.getMux?.();
      if (
        mux &&
        args.mutations.some(({ name }) => RESERVATION_MUTATIONS.has(name)) &&
        !args.supportsLiveRequest?.(RESERVE_OPPONENT_SEARCH)
      ) {
        return {
          ...mux,
          isEnabled: () => false,
          unavailableReason: () => 'live_request_bypass' as const,
        };
      }
      return mux;
    },
    fetchFn: (input, init) => {
      requireOwner();
      return args.fetchFn(input, init);
    },
  }).postMutations(args.mutations, args.signal);
}

export function appBlobTransport(args: {
  readonly config: ConfigService;
  readonly fetchFn: SyncApiFetch;
  readonly auth: SyncClientAuth;
  readonly getFreshAuthToken?: GetFreshAuthToken | undefined;
  readonly onAuthHttpStatus?:
    | ((status: number, accountId?: string) => void)
    | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
}): BlobTransport {
  return httpClient(args).blobs;
}

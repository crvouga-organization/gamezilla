import {
  type MutationRequestItem,
  type MutationVerdict,
  WITHDRAWAL_PATH,
} from '@platform/sync-engine-shared/v2';
import { validMutationResponse } from '@platform/sync-engine-wire-client/valid-mutation-response';
import {
  type CreateSyncHttpClientOptions,
  createSyncHttpClient,
  SyncApiAuthError,
} from './sync-http-client';

export type WithdrawalRequest = Pick<
  MutationRequestItem,
  'id' | 'name' | 'args'
>;
export type WithdrawalUpload = (
  request: WithdrawalRequest,
  signal: AbortSignal
) => Promise<MutationVerdict>;

type DirectUpload = Omit<CreateSyncHttpClientOptions, 'getMux' | 'paths'> & {
  readonly waitUntilAvailable?:
    | ((signal: AbortSignal) => Promise<void>)
    | undefined;
};

export async function postWithdrawal(
  options: DirectUpload,
  request: WithdrawalRequest,
  signal: AbortSignal
): Promise<MutationVerdict> {
  signal.throwIfAborted();
  const user = options.auth.getAccountId();
  const clientId = options.auth.getDeviceId();
  if (!user || !clientId) throw new SyncApiAuthError('expired');
  function checkOwner() {
    if (
      options.auth.getAccountId() !== user ||
      options.auth.getDeviceId() !== clientId
    )
      throw new SyncApiAuthError('expired');
  }
  if (options.waitUntilAvailable) {
    await options.waitUntilAvailable(signal);
    signal.throwIfAborted();
    checkOwner();
  }
  const client = createSyncHttpClient({
    ...options,
    paths: { query: '/api/query', mutations: `/api${WITHDRAWAL_PATH}` },
    getMux: undefined,
    fetchFn: (url, init) => {
      checkOwner();
      return options.fetchFn(url, init);
    },
  });
  const batch = [
    {
      ...request,
      clientId,
      queueId: request.id,
      seq: 1,
      createdAt: new Date(options.now()).toISOString(),
      originTraceparent: null,
    },
  ];
  const response = await client.postMutations(batch, signal);
  signal.throwIfAborted();
  checkOwner();
  if (
    !validMutationResponse(response, batch) ||
    response.ackSeq !== 1 ||
    !response.verdicts[0]
  )
    throw new Error('The withdrawal was not acknowledged.');
  return response.verdicts[0];
}

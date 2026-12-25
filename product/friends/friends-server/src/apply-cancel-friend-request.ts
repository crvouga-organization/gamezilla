import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import { cancelFriendRequestMutation } from '@product/friends-shared/cancel-friend-request-mutation';

export async function applyCancelFriendRequest(
  tx: SqlTx,
  env: MutationEnv,
  requestId: string
): Promise<WriteCaptureSnapshot> {
  const wrapped = wrapMutationDb(tx, env);
  await cancelFriendRequestMutation.run({ tx: wrapped.tx, env }, { requestId });
  return wrapped.getCapture();
}

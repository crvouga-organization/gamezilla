import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import { acceptFriendRequestMutation } from '@product/friends-shared/accept-friend-request-mutation';

export async function applyAcceptFriendRequest(
  tx: SqlTx,
  env: MutationEnv,
  requestId: string
): Promise<WriteCaptureSnapshot> {
  const wrapped = wrapMutationDb(tx, env);
  await acceptFriendRequestMutation.run({ tx: wrapped.tx, env }, { requestId });
  return wrapped.getCapture();
}

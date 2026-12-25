import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import { declineFriendRequestMutation } from '@product/friends-shared/decline-friend-request-mutation';

export async function applyDeclineFriendRequest(
  tx: SqlTx,
  env: MutationEnv,
  requestId: string
): Promise<WriteCaptureSnapshot> {
  const wrapped = wrapMutationDb(tx, env);
  await declineFriendRequestMutation.run(
    { tx: wrapped.tx, env },
    { requestId }
  );
  return wrapped.getCapture();
}

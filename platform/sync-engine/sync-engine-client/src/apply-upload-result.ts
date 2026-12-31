import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { MutationBatchResponse } from '@platform/sync-engine-shared/v2';
import {
  type RefusalHandling,
  resolveClearOptimisticIds,
  scheduleRejectedHook,
} from '@platform/sync-engine-snapshots-client/rejected-changes';
import {
  type StoredMutation,
  toWireRow,
} from '@platform/sync-engine-snapshots-client/stored-mutation-rows';
import type { TableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { validMutationResponse } from '@platform/sync-engine-wire-client/valid-mutation-response';
import {
  buildUploadAckStatements,
  commitUploadAckWithPeerCheck,
} from './optimistic-own-rows';
import type { AckFence } from './save-fence';
import { type AcknowledgedChange, acknowledgedChange } from './scope-progress';

export type UploadResultOptions = RefusalHandling & {
  readonly db: SqlClient;
  readonly clientId: () => string;
  readonly bus: TableChangeBus;
  readonly onCommitted?: (
    ids: readonly string[],
    requiresRepair: boolean
  ) => void;
  readonly onAckFence?:
    | ((
        mutationIds: readonly string[],
        change: AcknowledgedChange | null
      ) => Promise<AckFence>)
    | undefined;
};

export async function applyUploadResult(
  options: UploadResultOptions,
  pending: readonly StoredMutation[],
  result: unknown,
  now: () => number
): Promise<MutationBatchResponse> {
  if (!validMutationResponse(result, pending.map(toWireRow))) {
    throw new Error('Invalid mutation upload acknowledgement');
  }

  const nowIso = new Date(now()).toISOString();
  const clearIds = await resolveClearOptimisticIds(options, pending, result);
  const ids = pending.map((mutation) => mutation.id);
  const change = acknowledgedChange(ids, result, nowIso);
  const fence = await options.onAckFence?.(ids, change);
  const statements = buildUploadAckStatements({
    clientId: options.clientId(),
    clearIds,
    result,
    nowIso,
  });
  try {
    await commitUploadAckWithPeerCheck({
      db: options.db,
      clearIds,
      statements: [...(fence?.statements ?? []), ...statements],
      read: fence?.read,
    });
  } catch (error) {
    fence?.failed();
    throw error;
  }
  fence?.committed(result.topicPushSeqs);
  options.onCommitted?.(
    result.verdicts.map((verdict) => verdict.mutationId),
    result.verdicts.some((verdict) => verdict.status === 'rejected')
  );
  options.bus.emit(['sync_engine_mutations', 'sync_engine_write_rejections']);
  scheduleRejectedHook(options, result);
  return result;
}

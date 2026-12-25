import type { Clock } from '@platform/clock-shared/types';
import { createLogger } from '@platform/logger-shared/logger';
import {
  createServiceRecorder,
  type ServiceRecorder,
} from '@platform/observability-shared/experience-metrics';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { reconcileMutationReceipts } from '@platform/sync-engine-server/reconcile-mutation-receipts';

export async function reconcileConfirmedChanges(args: {
  readonly db: Pick<SqlClient, 'query' | 'run'>;
  readonly clock: Clock;
  readonly service?: ServiceRecorder;
}): Promise<void> {
  const service = args.service ?? createServiceRecorder();
  try {
    await reconcileMutationReceipts(args.db, {
      now: args.clock.now,
      report: (verdict) =>
        service.record('change-reconciled', verdict.problems.length === 0),
    });
  } catch (error: unknown) {
    createLogger({ name: 'change-reconciliation', now: args.clock.now }).error(
      'confirmed change reconciliation failed',
      { error }
    );
  }
}

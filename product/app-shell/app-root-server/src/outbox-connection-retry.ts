import {
  type ClaimRow,
  releaseLeases,
} from '@platform/outbox-shared/delivery-claim';
import { withRememberedOutboxEvents } from '@platform/outbox-shared/remembered-events';
import type { SqlClient } from '@platform/sql-client-shared/interface';

export async function withFreshOutboxConnectionRetry(args: {
  readonly openFreshSqlClient?: (() => Promise<SqlClient>) | undefined;
  readonly run: (
    db: SqlClient | undefined,
    onLeaseReleaseFailed: (claims: readonly ClaimRow[]) => void
  ) => Promise<void>;
}): Promise<void> {
  const unreleased: ClaimRow[] = [];
  const trackUnreleased = (claims: readonly ClaimRow[]): void => {
    unreleased.push(...claims);
  };
  try {
    await args.run(undefined, trackUnreleased);
  } catch (firstError: unknown) {
    if (args.openFreshSqlClient === undefined) throw firstError;
    const freshDb = await args.openFreshSqlClient();
    try {
      if (unreleased.length > 0) await releaseLeases(freshDb, unreleased);
      await withRememberedOutboxEvents(() =>
        args.run(freshDb, () => undefined)
      );
    } finally {
      await freshDb.disconnect().catch(() => undefined);
    }
  }
}

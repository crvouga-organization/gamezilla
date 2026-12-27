import sql from '@platform/sql-shared/sql';
import type { HarnessClientDbBundle } from './client';

export type QueuedMutation = {
  readonly id: string;
  readonly args: string;
};

export function queuedMutations({
  serial,
}: Pick<HarnessClientDbBundle, 'serial'>): Promise<QueuedMutation[]> {
  return serial.query(sql<QueuedMutation>`
    SELECT id, args FROM sync_engine_mutations
    WHERE deleted_at IS NULL
    ORDER BY seq ASC
  `);
}

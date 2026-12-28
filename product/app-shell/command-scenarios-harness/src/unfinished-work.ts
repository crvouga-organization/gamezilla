import { isUnfinished } from './commands';
import type { Change, Contents } from './database';
import type { Reaction } from './moments';

export const leavesWork = (changes: readonly Change[]): boolean =>
  changes.some(({ table, after }) => {
    if (after === null) return false;
    return table === 'sync_engine_operations'
      ? isUnfinished(after)
      : table === 'outbox_deliveries' && after['processed_at'] === null;
  });

export function finishesOwnOldWork(
  reactions: readonly Reaction[],
  changes: readonly Change[],
  before: Contents
): boolean {
  const events = before.get('outbox_events');
  const sent = reactions.flatMap(({ delivery }) =>
    delivery.envelopes.map(({ id }) => id)
  );
  return changes.some(({ table, before: old }) => {
    if (table !== 'outbox_deliveries' || old?.['processed_at'] !== null)
      return false;
    const cause = events?.get(String(old['event_id']))?.['causation_id'];
    return sent.some((id) => String(cause).includes(id));
  });
}

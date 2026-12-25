import { withOutboxCausation } from '@platform/outbox-shared/causation';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type {
  CommittedMutations,
  MutationTxWrapper,
} from '@platform/sync-engine-server/mutation-lifecycle';
import { drainAndNotifyOutbox } from './outbox-drain';
import { capturedOutboxScope } from './outbox-event-scope';

function mutationOutboxCausation(actorId: string, mutationId: string): string {
  return JSON.stringify([actorId, mutationId]);
}

export function scopeMutationOutbox(
  { tx, auth, mutationId }: Parameters<MutationTxWrapper>[0],
  registry?: OutboxConsumerRegistry
): ReturnType<MutationTxWrapper> {
  return withOutboxCausation(
    tx,
    mutationOutboxCausation(auth.actorId, mutationId),
    registry
  );
}

export async function drainCommittedMutationOutbox(
  args: {
    readonly batch: CommittedMutations;
  } & Omit<
    Parameters<typeof drainAndNotifyOutbox>[0],
    'db' | 'eventIds' | 'causationIds'
  >
): Promise<void> {
  const { batch, ...ports } = args;
  if (batch.captures !== undefined) {
    const scope = capturedOutboxScope(batch.captures, {
      nowMs: ports.clock.now(),
      ...(ports.consumerRegistry === undefined
        ? {}
        : { consumers: ports.consumerRegistry }),
    });
    if (scope.eventIds.length === 0) return;
    await drainAndNotifyOutbox({
      ...ports,
      db: batch.db,
      eventIds: scope.eventIds,
      ...(scope.eventTypes === undefined
        ? {}
        : { eventTypes: scope.eventTypes }),
    });
    return;
  }
  await drainAndNotifyOutbox({
    ...ports,
    db: batch.db,
    causationIds: batch.mutationIds.map((id) =>
      mutationOutboxCausation(batch.auth.actorId, id)
    ),
  });
}

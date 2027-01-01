import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationFeedback } from '@platform/sync-engine-client/use-mutation-feedback';
import {
  cancellationFeedbackArgsSchema,
  shareCancellationFeedbackMutation,
} from '@product/billing-shared/share-cancellation-feedback-mutation';
import { type Accessor, createMemo } from 'solid-js';

export function useFeedbackDelivery(subscriptionId: Accessor<string>) {
  const feedback = useMutationFeedback(
    shareCancellationFeedbackMutation.name,
    () => ({ subscriptionId: subscriptionId() })
  );
  const { rows, isLoading: choiceLoading } = createQuery(
    () => sql<{ args: string }>`
    SELECT args FROM sync_engine_mutations WHERE id = ${feedback()?.mutationId ?? ''}
  `
  );
  const rejectedAnswer = createMemo(() => {
    if (feedback()?.status !== 'rejected') return null;
    try {
      const value = cancellationFeedbackArgsSchema.safeParse(
        JSON.parse(rows()[0]?.args ?? 'null')
      );
      return value.success
        ? { reason: value.data.reason, comment: value.data.comment }
        : null;
    } catch {
      return null;
    }
  });
  const isLoading = () =>
    feedback() === undefined ||
    (feedback()?.status === 'rejected' && choiceLoading());
  return {
    status: () => feedback()?.status ?? null,
    mutationId: () => feedback()?.mutationId,
    rejectedAnswer,
    isLoading,
  };
}

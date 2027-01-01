import { useLingui } from '@platform/lingui-solid-client/macro';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { useMyId } from '@product/auth-client/use-current-user';
import type {
  CancellationFeedback,
  CancellationReason,
} from '@product/billing-shared/cancellation-feedback';
import { governingRow } from '@product/billing-shared/governing-row';
import { shareCancellationFeedbackMutation } from '@product/billing-shared/share-cancellation-feedback-mutation';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { CancellationFeedbackForm } from './cancellation-feedback-form';
import { useFeedbackDelivery } from './use-feedback-delivery';

type FeedbackQueryRow = {
  id: string;
  status: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean | number | null;
  canceled_at: string | null;
  reason: CancellationReason | null;
  comment: string | null;
};

function canceledGoverning(
  rows: readonly FeedbackQueryRow[]
): FeedbackQueryRow | null {
  const governing = governingRow(rows);
  if (governing === null) return null;
  if (governing.cancel_at_period_end) return governing;
  return governing.status === 'ended' && governing.canceled_at !== null
    ? governing
    : null;
}

function useCanceledSubscription() {
  const myId = useMyId();
  const { rows, isLoading } = createQuery(
    () => sql<FeedbackQueryRow>`
    SELECT subscription.id, subscription.status, subscription.current_period_end,
      subscription.cancel_at_period_end, subscription.canceled_at,
      feedback.reason, feedback.comment
    FROM billing_subscriptions AS subscription
    LEFT JOIN billing_cancellation_feedback AS feedback
      ON feedback.subscription_id = subscription.id AND feedback.deleted_at IS NULL
    WHERE subscription.account_id = ${myId()} AND subscription.deleted_at IS NULL
    ORDER BY subscription.updated_at DESC, subscription.id ASC, feedback.id ASC LIMIT 50
  `
  );
  return createMemo(() => (isLoading() ? null : canceledGoverning(rows())));
}

/** Reads only the acting person's canceled subscription and optional answer. */
export function CancellationFeedbackSection(props: {
  readonly onDone: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const canManage = useCan(PERMISSION.billingManage);
  const engine = useSyncEngine();
  const mutations = useMutationClient();
  const row = useCanceledSubscription();
  const delivery = useFeedbackDelivery(() => row()?.id ?? '');
  const saved = (): CancellationFeedback | null => {
    if (delivery.isLoading()) return null;
    const rejected = delivery.rejectedAnswer();
    if (rejected !== null) return rejected;
    const current = row();
    return current?.reason === null || current?.reason === undefined
      ? null
      : { reason: current.reason, comment: current.comment ?? '' };
  };
  const save = async (
    id: string,
    answer: CancellationFeedback
  ): Promise<string> => {
    const result = await mutations.mutate(shareCancellationFeedbackMutation, {
      subscriptionId: id,
      ...answer,
    });
    if (!result.ok)
      throw explained(
        result.failures[0]?.message ?? t`Feedback could not be saved`
      );
    return result.mutationId;
  };
  return (
    <Show when={canManage() && row()?.id} keyed>
      {(id) => (
        <CancellationFeedbackForm
          saved={saved()}
          online={engine.status().online}
          loading={delivery.isLoading()}
          delivery={delivery.status()}
          deliveryId={delivery.mutationId()}
          onDone={props.onDone}
          onSave={(answer) => save(id, answer)}
        />
      )}
    </Show>
  );
}

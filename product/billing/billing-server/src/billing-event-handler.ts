import type { CallbackResult } from '@platform/payments-shared/subscription';
import type {
  ExternalEvent,
  ExternalEventOutcome,
} from '@platform/sync-engine-results-shared/external-event';
import type { BillingRouteDeps } from '@product/billing-shared/billing-route-deps';
import { PREVIOUS_SUBSCRIPTION_KEY } from '@product/billing-shared/durable-billing-ids';
import * as z from 'zod';
import { reconcileVerifiedChange } from './reconcile-verified-change';
import { subscriptionChangeShape } from './subscription-change-schema';

export const BILLING_EVENT_SOURCE_PREFIX = 'billing:';

const UNLINKED_CUSTOMER_RETRY_MS = 60_000;

const DONE: ExternalEventOutcome = { kind: 'done' };

export type BillingEventPayload = {
  readonly change: CallbackResult;
  readonly readAtMs: number;
};

const billingEventPayloadSchema: z.ZodType<BillingEventPayload> = z.object({
  change: z.preprocess(
    (value) => {
      if (
        !value ||
        typeof value !== 'object' ||
        !('kind' in value) ||
        value.kind !== PREVIOUS_SUBSCRIPTION_KEY ||
        !(PREVIOUS_SUBSCRIPTION_KEY in value)
      )
        return value;
      return {
        ...value,
        kind: 'subscription',
        subscription: value[PREVIOUS_SUBSCRIPTION_KEY],
      };
    },
    z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('unverified') }),
      z.object({ kind: z.literal('ignored') }),
      z.object({
        kind: z.literal('payments'),
        provider: z.string(),
        customerId: z.string(),
        paidAtMs: z.number(),
      }),
      subscriptionChangeShape.extend({ kind: z.literal('subscription') }),
    ])
  ),
  readAtMs: z.number(),
});

export function billingEventHandler(
  deps: BillingRouteDeps
): (event: ExternalEvent) => Promise<ExternalEventOutcome> {
  const log = deps.log.child({ route: 'billing:callback' });
  return async (event) => {
    const provider = deps.billing?.byId.get(
      event.source.slice(event.source.indexOf(':') + 1)
    );
    if (provider === undefined) return { kind: 'unsupported' };
    const payload: unknown = JSON.parse(event.payload);
    if (
      payload &&
      typeof payload === 'object' &&
      'contractVersion' in payload &&
      payload.contractVersion !== 1
    )
      return { kind: 'unsupported' };
    const { change, readAtMs } = billingEventPayloadSchema.parse(payload);
    if (change.kind === 'unverified' || change.kind === 'ignored') return DONE;
    const outcome = await reconcileVerifiedChange(deps, log, {
      provider,
      change,
      readAtMs,
      readSubscription:
        change.kind === 'subscription'
          ? () => provider.readSubscription(change.subscriptionId)
          : async () => null,
    });
    return outcome === 'unlinked'
      ? { kind: 'defer', retryAfterMs: UNLINKED_CUSTOMER_RETRY_MS }
      : DONE;
  };
}

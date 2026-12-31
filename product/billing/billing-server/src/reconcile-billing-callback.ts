import type { Reconcile } from '@platform/notification-adapter-shared/notification-route';
import type {
  CallbackResult,
  ReadCallbackInput,
  SubscriptionBilling,
} from '@platform/payments-shared/subscription';
import {
  processExternalEvents,
  recordExternalEvent,
} from '@platform/sync-engine-server/external-events';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import type { BillingRouteDeps } from '@product/billing-shared/billing-route-deps';
import type { BillingEventPayload } from './billing-event-handler';
import {
  BILLING_EVENT_SOURCE_PREFIX,
  billingEventHandler,
} from './billing-event-handler';
import type { VerifiedReconciliation } from './reconcile-verified-change';

export type BillingCallbackHint = {
  readonly provider: SubscriptionBilling;
  readonly callback: ReadCallbackInput;
  readonly change: Extract<
    CallbackResult,
    { kind: 'subscription' | 'payments' }
  >;
  readonly readAtMs: number;
};

export type BillingCallbackReconciliation =
  | VerifiedReconciliation
  | 'too_large'
  | 'accepted';

export type ReconcileBillingCallback = Reconcile<
  BillingCallbackHint,
  BillingCallbackReconciliation
>;

function stripeEventIdFromRawBody(rawBody: string): string | null {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'id' in parsed &&
      typeof parsed.id === 'string' &&
      parsed.id.startsWith('evt_')
    ) {
      return parsed.id;
    }
    return null;
  } catch {
    return null;
  }
}

function extractCallbackEventId(hint: BillingCallbackHint): string {
  if (hint.change.eventId !== undefined && hint.change.eventId.length > 0) {
    return hint.change.eventId;
  }
  if (hint.provider.provider === 'stripe') {
    const eventId = stripeEventIdFromRawBody(hint.callback.rawBody);
    if (eventId !== null) return eventId;
  }
  return sha256Hex(hint.callback.rawBody);
}

export function reconcileBillingCallback(
  deps: BillingRouteDeps
): ReconcileBillingCallback {
  const handle = billingEventHandler(deps);
  return async (hint) => {
    const source = `${BILLING_EVENT_SOURCE_PREFIX}${hint.provider.provider}`;
    const eventDeps = {
      db: deps.getSqlClient(),
      now: () => deps.clock.now(),
      createId: deps.createId,
    };
    const payload: BillingEventPayload = {
      change: hint.change,
      readAtMs: hint.readAtMs,
    };
    const recorded = await recordExternalEvent(eventDeps, {
      source,
      eventId: extractCallbackEventId(hint),
      orderKey: null,
      payload: JSON.stringify({ contractVersion: 1, ...payload }),
    });
    if (recorded === 'too_large') return 'too_large';
    await processExternalEvents(eventDeps, source, handle);
    return 'accepted';
  };
}

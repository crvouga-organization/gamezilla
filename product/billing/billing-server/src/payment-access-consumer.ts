import {
  createServiceRecorder,
  type ServiceRecorder,
} from '@platform/observability-shared/experience-metrics';
import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import {
  accessAfterPayment,
  paymentAccessDue,
} from '@product/billing-shared/payment-access';

export function registerPaymentAccessCheck(
  registry: OutboxConsumerRegistry,
  service: () => ServiceRecorder = createServiceRecorder
): void {
  registry.register({
    id: 'billing-payment-access',
    delivery: 'background',
    on: paymentAccessDue,
    handler: async (ctx, payload) => {
      service().record(
        'access-after-payment',
        await accessAfterPayment(ctx.tx, payload)
      );
    },
  });
}

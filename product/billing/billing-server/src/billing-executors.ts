import type { BillingServices } from './billing-execution';
import { checkoutExecutor } from './checkout-executor';
import { portalExecutor } from './portal-executor';
import {
  confirmReturnExecutor,
  refreshExecutor,
} from './subscription-sync-executors';

export function billingExecutors(services: BillingServices) {
  return [
    checkoutExecutor(services),
    portalExecutor(services),
    confirmReturnExecutor(services),
    refreshExecutor(services),
  ];
}

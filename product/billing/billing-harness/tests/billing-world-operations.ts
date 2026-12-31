import type { Clock } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type {
  ExecuteCtx,
  MutationExecutor,
  OperationHandle,
} from '@platform/sync-engine-results-shared/mutation-executor';
import { OperationFault } from '@platform/sync-engine-server/operation-errors';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type { BillingServices } from '@product/billing-server/billing-execution';
import { checkoutExecutor } from '@product/billing-server/checkout-executor';
import {
  confirmReturnExecutor,
  refreshExecutor,
} from '@product/billing-server/subscription-sync-executors';
import { BILLING_OPERATION_REJECTIONS } from '@product/billing-shared/billing-operations';

export type BillingOperationName =
  | 'checkout'
  | 'checkout/return'
  | 'subscription/refresh';

type Operations = {
  readonly accountId: string;
  readonly db: SqlClient;
  readonly clock: Clock;
  readonly services: BillingServices;
};

const REFUSED = 409;
const UNAVAILABLE = 503;

function statusOf(error: unknown): number {
  if (error instanceof OperationFault) {
    if (error.failure.kind === 'rejected')
      return error.failure.code ===
        BILLING_OPERATION_REJECTIONS.providerUnavailable
        ? UNAVAILABLE
        : REFUSED;
    return UNAVAILABLE;
  }
  if (error instanceof MutationError) return REFUSED;
  throw error;
}

function executorFor(
  name: BillingOperationName,
  services: BillingServices
): MutationExecutor<unknown, unknown> {
  if (name === 'checkout') return checkoutExecutor(services);
  if (name === 'checkout/return') return confirmReturnExecutor(services);
  return refreshExecutor(services);
}

export function operationHandles() {
  let run = 0;
  return (): OperationHandle => {
    run += 1;
    const id = `operation-${String(run)}`;
    return {
      id,
      attempt: 1,
      idempotencyKey: id,
      step: (key, effect) => effect.run(`${id}:${key}`),
    };
  };
}

export function billingOperations(operations: Operations) {
  const { accountId, db, clock, services } = operations;
  const next = operationHandles();
  return async (name: BillingOperationName, args: unknown): Promise<number> => {
    const executor = executorFor(name, services);
    const env = {
      actorId: accountId,
      deviceId: 'device',
      accountId,
      isAnon: false,
      now: () => new Date(clock.now()),
    };
    const ctx: ExecuteCtx = {
      db,
      sql: db,
      env,
      blobs: {
        open: () => Promise.reject(new Error('no blobs')),
        bytes: () => Promise.reject(new Error('no blobs')),
      },
      operation: next(),
    };
    try {
      await executor.authorize?.({ db, env }, args);
      await executor.execute(ctx, args);
      return 200;
    } catch (error) {
      return statusOf(error);
    }
  };
}

import { BILLING_OPERATION_REJECTIONS } from '@product/billing-shared/billing-operations';
import type {
  BillingNotify,
  BillingRouteDeps,
} from '@product/billing-shared/billing-route-deps';
import { assert } from '@platform/assert-shared/singleton';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import { createLogger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type {
  ExecuteCtx,
  OperationHandle,
  StepEffect,
} from '@platform/sync-engine-results-shared/mutation-executor';
import {
  OperationFault,
  rejectOperation,
} from '@platform/sync-engine-server/operation-errors';
import * as z from 'zod';

export type BillingServices = {
  readonly billing: SubscriptionProviders | null;
  readonly notifier: (sql: SqlClient, now: () => number) => BillingNotify;
};

export type BillingRun = {
  readonly deps: BillingRouteDeps;
  readonly accountId: string;
  readonly providers: SubscriptionProviders;
  readonly operation: OperationHandle;
};

const REFUSALS = BILLING_OPERATION_REJECTIONS;

export function refuse(
  code: (typeof REFUSALS)[keyof typeof REFUSALS],
  message: string
): OperationFault {
  return rejectOperation(code, message);
}

function sequentialIds(operationId: string): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `${operationId}:${String(next)}`;
  };
}

export function billingRun(
  services: BillingServices,
  ctx: ExecuteCtx
): BillingRun {
  const accountId = ctx.env.accountId;
  const providers = services.billing;
  assert.defined(accountId, 'billing runs only for accounts the policy let in');
  assert.defined(
    providers,
    'billing runs only while the policy has billing on'
  );
  const now = (): number => ctx.env.now().getTime();
  const clock = { now };
  return {
    accountId,
    providers,
    operation: ctx.operation,
    deps: {
      getSqlClient: () => ctx.sql,
      billing: providers,
      createId: sequentialIds(ctx.operation.id),
      clock,
      log: createLogger({ name: 'billing', now }),
      notifyUser: services.notifier(ctx.sql, now),
    },
  };
}

async function atProvider<T>(
  run: BillingRun,
  failure: { readonly provider: string; readonly what: string },
  call: () => Promise<T>
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof OperationFault) throw error;
    run.deps.log.error('billing provider unavailable', {
      provider: failure.provider,
      operation: failure.what,
      errorType: error instanceof Error ? error.name : typeof error,
    });
    throw refuse(
      REFUSALS.providerUnavailable,
      'The billing provider is unavailable.'
    );
  }
}

export function providerStep<T>(
  run: BillingRun,
  step: {
    readonly key: string;
    readonly provider: string;
    readonly result: StepEffect<T>['result'];
    readonly call: () => Promise<T>;
  }
): Promise<T> {
  return run.operation.step(step.key, {
    run: () =>
      atProvider(run, { provider: step.provider, what: step.key }, step.call),
    result: step.result,
    reconcile: () => Promise.resolve({ found: false }),
  });
}

export type Reading<T> = { readonly value: T; readonly readAtMs: number };

export function providerReading<T>(
  run: BillingRun,
  step: {
    readonly key: string;
    readonly provider: string;
    readonly result: z.ZodType<T>;
    readonly call: () => Promise<T>;
  }
): Promise<Reading<T>> {
  return providerStep<Reading<T>>(run, {
    key: step.key,
    provider: step.provider,
    result: z.object({
      value: step.result,
      readAtMs: z.number(),
    }),
    call: async () => {
      const readAtMs = run.deps.clock.now();
      return { value: await step.call(), readAtMs };
    },
  });
}

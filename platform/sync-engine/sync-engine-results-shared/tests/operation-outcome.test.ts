import { expect, test } from 'bun:test';
import type { OperationWire } from '@platform/sync-engine-results-shared/operation-outcome';
import {
  isOperationStatus,
  operationParamsSchema,
  operationWireSchema,
  outcomeFromWire,
  validateSync,
} from '@platform/sync-engine-results-shared/operation-outcome';
import { operationOutcomeQuery } from '@platform/sync-engine-results-shared/operation-query';
import { withFrameworkQueries } from '@platform/sync-engine-results-shared/with-framework-queries';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { StandardSchemaV1 } from '@standard-schema/spec';

const NOW = 1_000_000;

const planSchema: StandardSchemaV1<unknown, { readonly planId: string }> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate(value) {
      const planId =
        typeof value === 'object' && value !== null && 'planId' in value
          ? value.planId
          : undefined;
      return typeof planId === 'string'
        ? { value: { planId } }
        : { issues: [{ message: 'planId required' }] };
    },
  },
};

function wire(patch: Partial<OperationWire>): OperationWire {
  return {
    status: 'accepted',
    attempts: 0,
    retryAtMs: null,
    reason: null,
    result: null,
    action: null,
    code: null,
    message: null,
    acceptedAtMs: NOW,
    completedAtMs: null,
    ...patch,
  };
}

test('every server status maps to exactly one client phase', () => {
  expect(
    outcomeFromWire(wire({ status: 'accepted' }), planSchema, NOW)
  ).toEqual({
    phase: 'accepted',
    executing: false,
  });
  expect(outcomeFromWire(wire({ status: 'running' }), planSchema, NOW)).toEqual(
    {
      phase: 'accepted',
      executing: true,
    }
  );
  expect(
    outcomeFromWire(
      wire({
        status: 'retrying',
        reason: 'rate_limited',
        attempts: 2,
        retryAtMs: NOW + 5,
      }),
      planSchema,
      NOW
    )
  ).toEqual({
    phase: 'retrying',
    reason: 'rate_limited',
    attempts: 2,
    retryAtMs: NOW + 5,
  });
  expect(
    outcomeFromWire(
      wire({ status: 'succeeded', result: { planId: 'pro' } }),
      planSchema,
      NOW
    )
  ).toEqual({ phase: 'succeeded', result: { planId: 'pro' } });
  expect(
    outcomeFromWire(
      wire({ status: 'rejected', code: 'card_declined', message: 'Declined' }),
      planSchema,
      NOW
    )
  ).toEqual({ phase: 'rejected', code: 'card_declined', message: 'Declined' });
  expect(
    outcomeFromWire(
      wire({ status: 'unresolved', reason: 'unknown_outcome' }),
      planSchema,
      NOW
    )
  ).toEqual({ phase: 'unresolved', reason: 'unknown_outcome' });
});

test('a capability is usable only before its expiry and never after', () => {
  const action = {
    kind: 'open_url' as const,
    url: 'https://pay.example/x',
    expiresAtMs: NOW + 10,
  };
  const live = wire({
    status: 'needs_action',
    result: { planId: 'pro' },
    action,
  });
  expect(outcomeFromWire(live, planSchema, NOW + 9)).toEqual({
    phase: 'needs_action',
    result: { planId: 'pro' },
    action,
  });
  expect(outcomeFromWire(live, planSchema, NOW + 10)).toEqual({
    phase: 'expired',
    result: { planId: 'pro' },
  });
  const scrubbed = wire({
    status: 'needs_action',
    result: { planId: 'pro' },
    action: null,
  });
  expect(outcomeFromWire(scrubbed, planSchema, NOW).phase).toBe('expired');
});

test('a device outside the capability audience sees a completed operation, not an expired one', () => {
  const other = wire({
    status: 'needs_action',
    result: { planId: 'pro' },
    action: null,
    reason: 'audience',
  });
  expect(outcomeFromWire(other, planSchema, NOW)).toEqual({
    phase: 'succeeded',
    result: { planId: 'pro' },
  });
});

test('a stored result that no longer satisfies the contract is surfaced, never trusted', () => {
  expect(
    outcomeFromWire(
      wire({ status: 'succeeded', result: { planId: 7 } }),
      planSchema,
      NOW
    )
  ).toEqual({ phase: 'unresolved', reason: 'invalid_result' });
});

test('the wire schema rejects malformed payloads at the trust boundary', () => {
  expect(validateSync(operationWireSchema, wire({})).ok).toBe(true);
  expect(validateSync(operationWireSchema, { status: 'bogus' }).ok).toBe(false);
  expect(validateSync(operationWireSchema, null).ok).toBe(false);
  expect(
    validateSync(operationWireSchema, { ...wire({}), action: { kind: 'x' } }).ok
  ).toBe(false);
});

test('only persisted operation statuses are valid on the wire', () => {
  for (const status of [
    'accepted',
    'running',
    'retrying',
    'needs_action',
    'succeeded',
    'rejected',
    'unresolved',
  ]) {
    expect(isOperationStatus(status)).toBe(true);
    expect(validateSync(operationWireSchema, { ...wire({}), status }).ok).toBe(
      true
    );
  }
  for (const status of ['queued', 'expired', 'RUNNING', null, 0]) {
    expect(isOperationStatus(status)).toBe(false);
    expect(validateSync(operationWireSchema, { ...wire({}), status }).ok).toBe(
      false
    );
  }
});

test('an operation lookup uses only its nonempty mutation ID', async () => {
  const { validate } = operationParamsSchema['~standard'];
  expect(await validate({ mutationId: 'checkout', actorId: 'other' })).toEqual({
    value: { mutationId: 'checkout' },
  });
  for (const params of [null, [], 'checkout']) {
    expect(await validate(params)).toEqual({
      issues: [{ message: 'Expected an object' }],
    });
  }
  for (const params of [{}, { mutationId: '' }, { mutationId: 7 }]) {
    expect(await validate(params)).toEqual({
      issues: [
        {
          message: 'mutationId must be a non-empty string',
          path: ['mutationId'],
        },
      ],
    });
  }
});

test('the framework owns operation lookup and scopes subscriptions to the current actor', () => {
  const product = defineQuery({ name: 'plan', result: planSchema });
  const shadow = defineQuery({
    name: 'syncEngineOperation',
    result: planSchema,
  });
  const registry = withFrameworkQueries({
    plan: product,
    syncEngineOperation: shadow,
  });
  expect(registry['plan']).toBe(product);
  expect(registry['syncEngineOperation']).toBe(operationOutcomeQuery);
  expect(operationOutcomeQuery.params).toBe(operationParamsSchema);
  expect(operationOutcomeQuery.result).toBe(operationWireSchema);
  const { entryChannel } = operationOutcomeQuery;
  if (typeof entryChannel !== 'function')
    throw new Error('Missing operation channel');
  const params = { mutationId: 'checkout', actorId: 'other' };
  expect(entryChannel(params, { actorId: 'alice' })).toEqual(['user:alice']);
  expect(entryChannel(params, { actorId: 'bob' })).toEqual(['user:bob']);
});

test('wire decoding preserves retry and completion times and limits action fields', () => {
  const retry = wire({ status: 'retrying', attempts: 2, retryAtMs: NOW + 30 });
  expect(validateSync(operationWireSchema, retry)).toEqual({
    ok: true,
    value: retry,
  });
  const action = {
    kind: 'open_url' as const,
    url: 'https://pay.example/checkout',
    expiresAtMs: NOW + 60,
  };
  const done = wire({
    status: 'needs_action',
    completedAtMs: NOW + 5,
    result: { planId: 'pro' },
    action,
  });
  const encoded = { ...done, action: { ...action, privateField: 'excluded' } };
  expect(validateSync(operationWireSchema, encoded)).toEqual({
    ok: true,
    value: done,
  });
});

test('malformed actions and non-finite timestamps invalidate the entire record', () => {
  const action = {
    kind: 'open_url' as const,
    url: 'https://pay.example/checkout',
    expiresAtMs: NOW + 60,
  };
  const done = wire({
    status: 'needs_action',
    result: { planId: 'pro' },
    action,
  });
  for (const patch of [
    { action: [] },
    { action: { ...action, url: 42 } },
    { action: { ...action, expiresAtMs: 'tomorrow' } },
    { action: { ...action, expiresAtMs: Number.NaN } },
    { completedAtMs: Number.POSITIVE_INFINITY },
    { retryAtMs: Number.NaN },
    { acceptedAtMs: Number.NEGATIVE_INFINITY },
  ]) {
    expect(validateSync(operationWireSchema, { ...done, ...patch })).toEqual({
      ok: false,
    });
  }
});

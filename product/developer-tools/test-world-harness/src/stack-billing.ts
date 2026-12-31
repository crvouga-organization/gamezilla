// @io-wall-ok clock

import { globalHttpFetch } from '@platform/http-client-shared/global';
import { createStripeClient } from '@platform/payments-stripe-server/stripe-subscription';
import sql from '@platform/sql-shared/sql';
import {
  BILLING_FIXTURE_DAY_MS,
  STACK_BILLING_TEST_KEY,
} from '@product/app-module-shared/billing-fixtures';
import { type LocalFixtureStack, withFixtureDatabase } from './stack-fixtures';

function requireLocalProvider(origin: string) {
  const endpoint = new URL(origin);
  if (
    endpoint.protocol !== 'http:' ||
    endpoint.hostname !== '127.0.0.1' ||
    !endpoint.port ||
    endpoint.origin !== origin
  )
    throw Error('Expected the isolated billing simulator origin');
}

export function localBillingClient(origin: string) {
  requireLocalProvider(origin);
  return createStripeClient(STACK_BILLING_TEST_KEY, {
    origin,
    fetch: globalHttpFetch,
  });
}

export async function advanceLocalBillingClock(
  origin: string,
  advance: number
) {
  requireLocalProvider(origin);
  const result = await globalHttpFetch(origin + '/__admin/clock', {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ advance }),
  });
  if (!result.ok)
    throw Error(
      'Could not advance simulated provider time (' +
        String(result.status) +
        ')'
    );
}

async function providerFaults(
  origin: string,
  method: 'POST' | 'GET' | 'DELETE'
) {
  requireLocalProvider(origin);
  const result = await globalHttpFetch(origin + '/__admin/faults', {
    method,
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    ...(method === 'POST'
      ? { body: JSON.stringify({ status: 503, count: 500 }) }
      : {}),
  });
  if (!result.ok)
    throw Error(
      'Simulator fault control failed (' + String(result.status) + ')'
    );
  if (method !== 'GET') return 0;
  return faultHits(await result.json());
}
function faultHits(body: unknown) {
  if (
    !body ||
    typeof body !== 'object' ||
    !('faults' in body) ||
    !Array.isArray(body.faults)
  )
    throw Error('Unexpected simulator response');
  const first: unknown = body.faults[0];
  if (
    !first ||
    typeof first !== 'object' ||
    !('hits' in first) ||
    typeof first.hits !== 'number'
  )
    throw Error('Missing simulator fault count');
  return first.hits;
}

export function providerOutage(stack: LocalFixtureStack) {
  const control = (method: 'POST' | 'GET' | 'DELETE') =>
    providerFaults(stack.billing, method);
  return {
    start: () => control('POST'),
    stop: () => control('DELETE'),
    hits: () => control('GET'),
    agePeriod: (days: 6 | 8) =>
      withFixtureDatabase(stack, (db) =>
        db.transaction(async (tx) => {
          const now = Date.now();
          const end = now - days * BILLING_FIXTURE_DAY_MS;
          const period = new Date(end).toISOString();
          const previous = new Date(
            end - 30 * BILLING_FIXTURE_DAY_MS
          ).toISOString();
          const changed = await tx.query(sql<{
            id: string;
          }>`UPDATE billing_subscriptions SET
       current_period_end=${period}, confirmed_at=${previous}, read_at=${previous},
       updated_at=${new Date(now).toISOString()}
       WHERE status='active' AND deleted_at IS NULL AND provider='stripe'
       RETURNING id`);
          if (changed.length !== 1)
            throw Error('Expected one paid local membership');
        })
      ),
  };
}

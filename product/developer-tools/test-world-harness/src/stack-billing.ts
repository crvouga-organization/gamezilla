import { globalHttpFetch } from '@platform/http-client-shared/global';
import { createStripeClient } from '@platform/payments-stripe-server/stripe-subscription';
import { STACK_BILLING_TEST_KEY } from '@product/app-module-shared/harness-constants';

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

export async function providerFaults(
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

// @io-wall-ok random
import { expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { CONTRACT_OFFER } from '@pkgs/billing-root-shared-ts/contract-fixtures';
import { membershipGrantsAccess } from '@pkgs/billing-root-shared-ts/precedence';
import { AppleMembershipBilling } from '@pkgs/billing-store-server-ts/apple-membership';
import { GoogleMembershipBilling } from '@pkgs/billing-store-server-ts/google-membership';
import { timingSafeEqualStrings } from '@pkgs/billing-store-server-ts/store-jwt';

const { privateKey: ecPrivateKey } = generateKeyPairSync('ec', {
  namedCurve: 'P-256',
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const { privateKey: rsaPrivateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const NOW_MS = 1_750_000_000_000;
const FUTURE_MS = NOW_MS + 30 * 86_400_000;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const APPLE_SANDBOX_API_HOST = 'api.storekit-sandbox.itunes.apple.com';

function isAppleSandboxApiUrl(value: string): boolean {
  try {
    return new URL(value).hostname === APPLE_SANDBOX_API_HOST;
  } catch {
    return false;
  }
}

function makeAppleBilling(args: {
  readonly jwsMap: Readonly<Record<string, Record<string, unknown>>>;
  readonly fetch: (input: RequestInfo | URL) => Promise<Response>;
}): AppleMembershipBilling {
  return new AppleMembershipBilling({
    keyId: 'KEY1234567',
    issuerId: 'issuer-uuid',
    privateKeyPem: ecPrivateKey,
    bundleId: 'app.exampleproduct.mobile',
    offer: CONTRACT_OFFER,
    now: () => NOW_MS,
    verifyJws: (jws) =>
      new Promise((resolve) => {
        resolve(args.jwsMap[jws] ?? null);
      }),
    fetch: args.fetch,
  });
}

function requestUrl(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function makeGoogleBilling(onAck: () => void): GoogleMembershipBilling {
  return new GoogleMembershipBilling({
    packageName: 'app.exampleproduct.mobile',
    serviceAccount: {
      clientEmail: 'billing@exampleproduct.iam.gserviceaccount.com',
      privateKey: rsaPrivateKey,
    },
    pubsubVerificationToken: 'rtdn-secret-token',
    offer: CONTRACT_OFFER,
    now: () => NOW_MS,
    fetch: (input) =>
      new Promise((resolve) => {
        const url = requestUrl(input);
        if (url === 'https://oauth2.googleapis.com/token') {
          resolve(
            jsonResponse({ access_token: 'ya29.test', expires_in: 3600 })
          );
          return;
        }
        if (url.endsWith(':acknowledge')) {
          onAck();
          resolve(new Response(null, { status: 204 }));
          return;
        }
        if (url.includes('/purchases/subscriptionsv2/tokens/tok_abc')) {
          resolve(
            jsonResponse({
              subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
              acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
              externalAccountIdentifiers: {
                obfuscatedExternalAccountId: 'acc-999',
              },
              lineItems: [
                {
                  productId: 'subscription_monthly',
                  expiryTime: new Date(FUTURE_MS).toISOString(),
                  autoRenewingPlan: { autoRenewEnabled: true },
                },
              ],
            })
          );
          return;
        }
        resolve(jsonResponse({}, 404));
      }),
  });
}

test('AppleMembershipBilling verifies purchase with sandbox fallback', async () => {
  const calls: string[] = [];
  const billing = makeAppleBilling({
    jwsMap: {
      'tx-jws': {
        originalTransactionId: 'orig_1001',
        productId: 'subscription_monthly',
        bundleId: 'app.exampleproduct.mobile',
        expiresDate: FUTURE_MS,
        appAccountToken: 'acc-123',
      },
      'ren-jws': { autoRenewStatus: 1 },
    },
    fetch: (input) =>
      new Promise((resolve) => {
        const url = requestUrl(input);
        calls.push(url);
        if (
          url.startsWith(
            'https://api.storekit.itunes.apple.com/inApps/v1/transactions/'
          )
        ) {
          resolve(jsonResponse({ errorCode: 4040010 }, 404));
          return;
        }
        if (url.includes('/inApps/v1/transactions/tx_55')) {
          resolve(jsonResponse({ signedTransactionInfo: 'tx-jws' }));
          return;
        }
        resolve(
          jsonResponse({
            data: [
              {
                lastTransactions: [
                  {
                    originalTransactionId: 'orig_1001',
                    status: 1,
                    signedTransactionInfo: 'tx-jws',
                    signedRenewalInfo: 'ren-jws',
                  },
                ],
              },
            ],
          })
        );
      }),
  });

  const paid = await billing.readPaidCheckout('tx_55');
  expect(paid?.accountId).toBe('acc-123');
  expect(paid?.change.offerPriceKey).toBe('subscription_monthly');
  expect(paid?.change.membership.status).toBe('active');
  expect(calls.some((u) => isAppleSandboxApiUrl(u))).toBe(true);
});

test('Apple sandbox URL check requires the StoreKit sandbox hostname', () => {
  expect(
    isAppleSandboxApiUrl(
      'https://api.storekit-sandbox.itunes.apple.com/inApps/v1/transactions/tx_55'
    )
  ).toBe(true);
  expect(
    isAppleSandboxApiUrl(
      'https://evil.example/?q=storekit-sandbox.itunes.apple.com'
    )
  ).toBe(false);
  expect(
    isAppleSandboxApiUrl(
      'https://storekit-sandbox.itunes.apple.com.evil.example/inApps/v1/transactions/tx_55'
    )
  ).toBe(false);
  expect(
    isAppleSandboxApiUrl(
      'https://notstorekit-sandbox.itunes.apple.com/inApps/v1/transactions/tx_55'
    )
  ).toBe(false);
  expect(
    isAppleSandboxApiUrl(
      'https://api.storekit.itunes.apple.com/inApps/v1/transactions/tx_55'
    )
  ).toBe(false);
});

function makeAppleCallbackBilling(expiredAtMs: number): AppleMembershipBilling {
  return makeAppleBilling({
    jwsMap: {
      'payload-cancel': {
        notificationType: 'DID_CHANGE_RENEWAL_STATUS',
        data: {
          bundleId: 'app.exampleproduct.mobile',
          status: 1,
          signedTransactionInfo: 'tx-active',
          signedRenewalInfo: 'ren-off',
        },
      },
      'payload-refund': {
        notificationType: 'REFUND',
        data: {
          bundleId: 'app.exampleproduct.mobile',
          signedTransactionInfo: 'tx-revoked',
          signedRenewalInfo: 'ren-off',
        },
      },
      'payload-expired': {
        notificationType: 'EXPIRED',
        data: {
          bundleId: 'app.exampleproduct.mobile',
          status: 2,
          signedTransactionInfo: 'tx-expired',
          signedRenewalInfo: 'ren-off',
        },
      },
      'tx-active': {
        originalTransactionId: 'orig_2002',
        productId: 'subscription_yearly',
        bundleId: 'app.exampleproduct.mobile',
        expiresDate: FUTURE_MS,
      },
      'tx-revoked': {
        originalTransactionId: 'orig_2002',
        productId: 'subscription_yearly',
        bundleId: 'app.exampleproduct.mobile',
        expiresDate: FUTURE_MS,
        revocationDate: NOW_MS,
      },
      'tx-expired': {
        originalTransactionId: 'orig_2002',
        productId: 'subscription_yearly',
        bundleId: 'app.exampleproduct.mobile',
        expiresDate: expiredAtMs,
      },
      'ren-off': { autoRenewStatus: 0 },
    },
    fetch: () =>
      new Promise((resolve) => {
        resolve(jsonResponse({}, 500));
      }),
  });
}

test('AppleMembershipBilling handles ASSN v2 lifecycle callbacks and rejects forged JWS', async () => {
  const expiredAtMs = NOW_MS - 86_400_000;
  const billing = makeAppleCallbackBilling(expiredAtMs);

  const canceled = await billing.readCallback({
    headers: new Headers(),
    rawBody: JSON.stringify({ signedPayload: 'payload-cancel' }),
  });
  expect(canceled.kind).toBe('membership');
  if (canceled.kind === 'membership') {
    expect(canceled.membership.endsAtPeriodEnd).toBe(true);
    expect(canceled.membership.periodEndMs).toBe(FUTURE_MS);
    expect(canceled.offerPriceKey).toBe('subscription_yearly');
  }

  const refunded = await billing.readCallback({
    headers: new Headers(),
    rawBody: JSON.stringify({ signedPayload: 'payload-refund' }),
  });
  expect(refunded.kind).toBe('membership');
  if (refunded.kind === 'membership') {
    expect(refunded.membership.status).toBe('ended');
    expect(refunded.membership.periodEndMs).toBeNull();
    expect(
      membershipGrantsAccess(
        { ...refunded.membership, verifiedAtMs: NOW_MS },
        {
          nowMs: NOW_MS,
          graceMs: 7 * 24 * 60 * 60 * 1000,
          confirmedAtMs: NOW_MS,
        }
      )
    ).toBe(false);
  }

  const expired = await billing.readCallback({
    headers: new Headers(),
    rawBody: JSON.stringify({ signedPayload: 'payload-expired' }),
  });
  expect(expired.kind).toBe('membership');
  if (expired.kind === 'membership') {
    expect(expired.membership.status).toBe('ended');
    expect(expired.membership.periodEndMs).toBe(expiredAtMs);
  }

  const invalid = await billing.readCallback({
    headers: new Headers(),
    rawBody: JSON.stringify({ signedPayload: 'forged-jws' }),
  });
  expect(invalid).toEqual({ kind: 'unverified' });
});

test('GoogleMembershipBilling verifies purchase, acknowledges, and handles RTDN callbacks', async () => {
  let acknowledged = false;
  const billing = makeGoogleBilling(() => {
    acknowledged = true;
  });

  const paid = await billing.readPaidCheckout('tok_abc');
  expect(acknowledged).toBe(false);
  expect(paid?.accountId).toBe('acc-999');
  expect(paid?.change.offerPriceKey).toBe('subscription_monthly');
  expect(paid?.change.membership.status).toBe('active');
  await billing.acknowledgePaidCheckout('tok_abc');
  expect(acknowledged).toBe(true);

  const rtdnData = Buffer.from(
    JSON.stringify({
      packageName: 'app.exampleproduct.mobile',
      subscriptionNotification: {
        notificationType: 2,
        purchaseToken: 'tok_abc',
      },
    })
  ).toString('base64');
  const cb = await billing.readCallback({
    headers: new Headers({ Authorization: 'Bearer rtdn-secret-token' }),
    rawBody: JSON.stringify({ message: { data: rtdnData } }),
  });
  expect(cb.kind).toBe('membership');

  const badAuth = await billing.readCallback({
    headers: new Headers({ Authorization: 'Bearer wrong-token' }),
    rawBody: JSON.stringify({ message: { data: rtdnData } }),
  });
  expect(badAuth).toEqual({ kind: 'unverified' });
  expect(timingSafeEqualStrings('abc', 'abc')).toBe(true);
  expect(timingSafeEqualStrings('abc', 'abd')).toBe(false);
});

test('AppleMembershipBilling normalizes uppercase StoreKit UUID appAccountToken', async () => {
  const billing = makeAppleBilling({
    jwsMap: {
      'tx-uuid': {
        originalTransactionId: 'orig_3003',
        productId: 'subscription_monthly',
        bundleId: 'app.exampleproduct.mobile',
        expiresDate: FUTURE_MS,
        appAccountToken: '550E8400-E29B-41D4-A716-446655440000',
      },
    },
    fetch: (input) =>
      new Promise((resolve) => {
        const url = requestUrl(input);
        if (url.includes('/inApps/v1/transactions/tx_uuid')) {
          resolve(jsonResponse({ signedTransactionInfo: 'tx-uuid' }));
          return;
        }
        resolve(jsonResponse({}, 404));
      }),
  });

  const paid = await billing.readPaidCheckout('tx_uuid');
  expect(paid?.accountId).toBe('550e8400-e29b-41d4-a716-446655440000');
});

import { createHmac } from 'node:crypto';
import { assert } from '@platform/assert-shared/singleton';
import { createNoopLogger, type Logger } from '@platform/logger-shared/logger';
import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import {
  isSubscriptionProviderId,
  subscriptionCallbackPath,
} from '@platform/payments-shared/providers';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import { reconcileStripeOffer } from '@platform/payments-stripe-shared/offer-reconcile';
import {
  createStripeClient,
  createStripeSubscriptionBilling,
} from './stripe-subscription';

export const EMBEDDED_STRIPE_PROVIDER_ID = 'stripe-test';
export const EMBEDDED_STRIPE_PATH_PREFIX = '/api/billing/test-stripe';

const INTERNAL_ORIGIN = 'http://stripe-test.internal';
const ACCOUNT_ID = 'acct_embedded_test';
const MAX_SNAPSHOT_RECORDS = 400;
const STALE_RECORD_AGE_S = 24 * 60 * 60;

const ALLOWED_HOSTED_PATH =
  /^\/(?:c\/pay\/[A-Za-z0-9_-]+|p\/session\/[A-Za-z0-9_-]+|c\/3ds\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+)$/;

const CATALOG_RECORD_KINDS: ReadonlySet<string> = new Set([
  'products',
  'prices',
  'coupons',
  'promotionCodes',
  'portalConfigurations',
  'webhookEndpoints',
]);

export type EmbeddedStripeCredentials = {
  readonly secretKey: string;
  readonly webhookSecret: string;
};

export type CapturedStripeWebhook = {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly rawBody: string;
};

export type EmbeddedStripeStateIo = {
  readonly read: () => Promise<string | null>;
  readonly write: (serialized: string) => Promise<void>;
};

export type EmbeddedStripeStateStore = {
  readonly withLock: <T>(
    run: (io: EmbeddedStripeStateIo) => Promise<T>
  ) => Promise<T>;
};

export type EmbeddedStripeHostOptions = {
  readonly provider?: string;
  readonly apiOrigin: string;
  readonly publicPathPrefix?: string;
  readonly offer: SubscriptionOffer;
  readonly credentials: EmbeddedStripeCredentials;
  readonly store: EmbeddedStripeStateStore;
  readonly now: () => number;
  readonly deliverWebhook: (webhook: CapturedStripeWebhook) => Promise<void>;
  readonly log?: Logger;
};

export type EmbeddedStripeHost = {
  readonly provider: string;
  readonly publicUrl: string;
  readonly callbackUrl: string;
  readonly billing: SubscriptionBilling;
  readonly handleHostedRequest: (request: Request) => Promise<Response>;
};

function hmacHex(secret: string, label: string): string {
  return createHmac('sha256', secret).update(label).digest('hex');
}

export function deriveEmbeddedStripeCredentials(
  masterSecret: string
): EmbeddedStripeCredentials {
  assert.nonEmptyString(
    masterSecret,
    'embedded Stripe masterSecret must be non-empty'
  );
  return {
    secretKey: `sk_test_em_${hmacHex(masterSecret, 'embedded-stripe:secret-key').slice(0, 32)}`,
    webhookSecret: `whsec_em_${hmacHex(masterSecret, 'embedded-stripe:webhook-secret').slice(0, 32)}`,
  };
}

export function isAllowedHostedStripePath(relativePath: string): boolean {
  if (relativePath.includes('..') || relativePath.includes('%')) return false;
  return ALLOWED_HOSTED_PATH.test(relativePath);
}

export type EmbeddedStripeSnapshotRecord = {
  readonly collection: string;
  readonly id: string;
  readonly seq?: number;
  readonly value?: unknown;
  readonly raw?: string;
};

export type EmbeddedStripeSnapshotDocument = {
  readonly format: 'emulates.snapshot/v1';
  readonly schemaVersion?: number;
  readonly service?: string;
  readonly records: EmbeddedStripeSnapshotRecord[];
  readonly sequences?: {
    readonly name: string;
    readonly kind: string;
    readonly value: number;
  }[];
  readonly clock?: {
    readonly now: number;
    readonly frozen: boolean;
    readonly autoAdvanceMs?: number;
  };
  readonly seed?: number | string;
  readonly rng?: {
    readonly state: number;
    readonly faults?: number;
    readonly latency?: number;
  };
  readonly faults?: unknown;
  readonly latency?: unknown;
  readonly virtualTime?: boolean;
  readonly webhooks?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSnapshotRecord(
  value: unknown
): value is EmbeddedStripeSnapshotRecord {
  return (
    isRecord(value) &&
    typeof value['collection'] === 'string' &&
    typeof value['id'] === 'string'
  );
}

function isSnapshotDocument(
  value: unknown
): value is EmbeddedStripeSnapshotDocument {
  return (
    isRecord(value) &&
    value['format'] === 'emulates.snapshot/v1' &&
    Array.isArray(value['records']) &&
    value['records'].every(isSnapshotRecord)
  );
}

function readRecordTimestampS(record: unknown): number | null {
  if (!isRecord(record)) return null;
  const direct = record['created'];
  if (typeof direct === 'number' && Number.isFinite(direct)) return direct;
  const nested = record['customer'];
  if (isRecord(nested) && typeof nested['created'] === 'number') {
    return nested['created'];
  }
  return null;
}

function recordCollectionName(collection: string): string {
  const parts = collection.split(':');
  return parts.at(-1) ?? collection;
}

export function pruneEmbeddedStripeSnapshot<
  T extends EmbeddedStripeSnapshotDocument,
>(doc: T, nowMs: number): T {
  if (doc.records.length <= MAX_SNAPSHOT_RECORDS) return doc;
  const cutoffS = Math.floor(nowMs / 1000) - STALE_RECORD_AGE_S;
  const kept = doc.records.filter((entry) => {
    if (CATALOG_RECORD_KINDS.has(recordCollectionName(entry.collection))) {
      return true;
    }
    const createdS = readRecordTimestampS(entry.value);
    return createdS === null || createdS >= cutoffS;
  });
  return { ...doc, records: kept };
}

function headersToRecord(headers: Headers): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

function createFixedClock(now: () => number) {
  return {
    now,
    set: () => undefined,
    advance: () => undefined,
    freeze: () => undefined,
    unfreeze: () => undefined,
    reset: () => undefined,
    state: () => ({ now: now(), frozen: false, offsetMs: 0 }),
  };
}

function isMutatingMethod(method: string): boolean {
  const upper = method.toUpperCase();
  return upper !== 'GET' && upper !== 'HEAD' && upper !== 'OPTIONS';
}

function hostedPageResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('cache-control', 'no-store');
  headers.set('x-robots-tag', 'noindex, nofollow');
  headers.set('x-content-type-options', 'nosniff');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function stripPublicPrefix(pathname: string, prefix: string): string | null {
  const normalized = prefix.replace(/\/+$/, '');
  if (!pathname.startsWith(`${normalized}/`)) return null;
  return pathname.slice(normalized.length);
}

type RunRequestResult = {
  readonly response: Response;
  readonly webhooks: readonly CapturedStripeWebhook[];
};

async function openRuntime(args: {
  readonly publicUrl: string;
  readonly callbackUrl: string;
  readonly credentials: EmbeddedStripeCredentials;
  readonly now: () => number;
  readonly webhooks: CapturedStripeWebhook[];
}) {
  const { createRuntime } = await import('emulates/stripe');
  return createRuntime({
    clock: createFixedClock(args.now),
    publicUrl: args.publicUrl,
    accounts: [
      {
        id: ACCOUNT_ID,
        keys: [args.credentials.secretKey],
        webhookSecrets: { [args.callbackUrl]: args.credentials.webhookSecret },
      },
    ],
    webhooks: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        const rawBody = await req.text();
        args.webhooks.push({
          url: req.url,
          headers: headersToRecord(req.headers),
          rawBody,
        });
        return Response.json({ received: true }, { status: 200 });
      },
    },
  });
}

async function seedCatalog(args: {
  readonly runtime: Awaited<ReturnType<typeof openRuntime>>;
  readonly secretKey: string;
  readonly offer: SubscriptionOffer;
  readonly callbackUrl: string;
  readonly log: Logger;
}): Promise<void> {
  const stripe = createStripeClient(args.secretKey, {
    origin: INTERNAL_ORIGIN,
    fetch: (input, init) => args.runtime.fetch(new Request(input, init)),
  });
  await reconcileStripeOffer(
    stripe,
    args.offer,
    { callbackUrl: args.callbackUrl, skipWebhookEndpoint: true },
    args.log
  );
  await args.runtime.webhooks.flush();
}

function parseSnapshotDocument(stored: string): EmbeddedStripeSnapshotDocument {
  const parsed: unknown = JSON.parse(stored);
  if (!isSnapshotDocument(parsed)) {
    throw new Error('stored embedded Stripe snapshot is malformed');
  }
  return parsed;
}

async function runInsideLock(args: {
  readonly options: EmbeddedStripeHostOptions;
  readonly publicUrl: string;
  readonly callbackUrl: string;
  readonly request: Request;
  readonly log: Logger;
}): Promise<RunRequestResult> {
  const { options, publicUrl, callbackUrl, request, log } = args;
  return options.store.withLock(async (io) => {
    const webhooks: CapturedStripeWebhook[] = [];
    const runtime = await openRuntime({
      publicUrl,
      callbackUrl,
      credentials: options.credentials,
      now: options.now,
      webhooks,
    });
    try {
      const stored = await io.read();
      const initialized = stored === null;
      if (stored !== null) {
        const imported = runtime.snapshots.import(
          parseSnapshotDocument(stored)
        );
        runtime.snapshots.restore(imported.id);
        await Promise.resolve();
      } else {
        await seedCatalog({
          runtime,
          secretKey: options.credentials.secretKey,
          offer: options.offer,
          callbackUrl,
          log,
        });
        webhooks.length = 0;
      }
      const rawResponse = await runtime.fetch(request);
      await runtime.webhooks.flush();
      const body = await rawResponse.arrayBuffer();
      const response = new Response(body, {
        status: rawResponse.status,
        statusText: rawResponse.statusText,
        headers: rawResponse.headers,
      });
      if (initialized || isMutatingMethod(request.method)) {
        const snap = runtime.snapshots.create({ name: 'state' });
        const exported = pruneEmbeddedStripeSnapshot(
          runtime.snapshots.export(snap.id),
          options.now()
        );
        await io.write(JSON.stringify(exported));
      }
      return { response, webhooks };
    } finally {
      runtime.stop();
    }
  });
}

async function dispatchCapturedWebhooks(
  webhooks: readonly CapturedStripeWebhook[],
  deliver: (webhook: CapturedStripeWebhook) => Promise<void>,
  log: Logger
): Promise<void> {
  for (const webhook of webhooks) {
    try {
      await deliver(webhook);
    } catch (error) {
      log.warn('embedded test Stripe webhook delivery failed', {
        url: webhook.url,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function createHostedRequestHandler(args: {
  readonly pathPrefix: string;
  readonly origin: string;
  readonly execute: (request: Request) => Promise<Response>;
}): (request: Request) => Promise<Response> {
  return async (request) => {
    const url = new URL(request.url);
    const relativePath = stripPublicPrefix(url.pathname, args.pathPrefix);
    if (
      relativePath === null ||
      !isAllowedHostedStripePath(relativePath) ||
      (request.method !== 'GET' && request.method !== 'POST')
    ) {
      return new Response('Not found', {
        status: 404,
        headers: { 'cache-control': 'no-store' },
      });
    }
    const innerUrl = new URL(`${relativePath}${url.search}`, args.origin);
    const innerHeaders = new Headers();
    const contentType = request.headers.get('content-type');
    if (contentType !== null) innerHeaders.set('content-type', contentType);
    const body =
      request.method === 'POST' ? await request.arrayBuffer() : undefined;
    const innerRequest = new Request(innerUrl, {
      method: request.method,
      headers: innerHeaders,
      ...(body === undefined ? {} : { body }),
    });
    return hostedPageResponse(await args.execute(innerRequest));
  };
}

export function createEmbeddedStripeHost(
  options: EmbeddedStripeHostOptions
): EmbeddedStripeHost {
  const provider = options.provider ?? EMBEDDED_STRIPE_PROVIDER_ID;
  assert.ok(
    isSubscriptionProviderId(provider),
    `embedded Stripe provider '${provider}' must be a lowercase slug`
  );
  const pathPrefix = (
    options.publicPathPrefix ?? EMBEDDED_STRIPE_PATH_PREFIX
  ).replace(/\/+$/, '');
  const origin = options.apiOrigin.replace(/\/+$/, '');
  const publicUrl = `${origin}${pathPrefix}`;
  const callbackUrl = `${origin}${subscriptionCallbackPath(options.offer, provider)}`;
  const log = options.log ?? createNoopLogger();

  const execute = async (request: Request): Promise<Response> => {
    const result = await runInsideLock({
      options,
      publicUrl,
      callbackUrl,
      request,
      log,
    });
    await dispatchCapturedWebhooks(
      result.webhooks,
      options.deliverWebhook,
      log
    );
    return result.response;
  };

  const billing = createStripeSubscriptionBilling({
    provider,
    secretKey: options.credentials.secretKey,
    webhookSecret: options.credentials.webhookSecret,
    offer: options.offer,
    now: options.now,
    transport: {
      origin: INTERNAL_ORIGIN,
      maxNetworkRetries: 0,
      fetch: (input, init) => execute(new Request(input, init)),
    },
  });

  return {
    provider,
    publicUrl,
    callbackUrl,
    billing,
    handleHostedRequest: createHostedRequestHandler({
      pathPrefix,
      origin,
      execute,
    }),
  };
}

import type { Logger } from '@platform/logger-shared/logger';
import type { SubscriptionProviderModule } from '@platform/payments-shared/provider-module';
import type { SubscriptionBilling } from '@platform/payments-shared/subscription';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { readBillingTestProviderBinding } from '@product/app-root-shared/env';
import type { createApiSecretStore } from '@product/app-root-shared/secret-store';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import type { ExecutionContext } from '@product/app-root-shared/worker-handler';
import { toHonoExecutionContext } from './worker-execution-context';

export const EMBEDDED_TEST_STRIPE_PROVIDER = 'stripe-test';
export const EMBEDDED_TEST_STRIPE_PREFIX = '/api/billing/test-stripe/';

export type EmbeddedStripeHandler = (
  request: Request,
  env: ApiWorkerEnv,
  ctx: ExecutionContext
) => Promise<Response>;

type DispatchableApp = {
  readonly fetch: (
    request: Request,
    env: ApiWorkerEnv,
    ctx: ReturnType<typeof toHonoExecutionContext>
  ) => Response | Promise<Response>;
};

export type EmbeddedStripeRuntimeSlot = {
  readonly providerModule: SubscriptionProviderModule;
  readonly handleRequest: EmbeddedStripeHandler;
};

function lazyBillingAdapter(
  provider: string,
  load: () => Promise<SubscriptionBilling>
): SubscriptionBilling {
  let pending: Promise<SubscriptionBilling> | undefined;
  const billing = (): Promise<SubscriptionBilling> => {
    pending ??= load().catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
  return {
    provider,
    cancelSubscription: (id) => billing().then((b) => b.cancelSubscription(id)),
    readPayments: (id) => billing().then((b) => b.readPayments(id)),
    refundPayment: (id) => billing().then((b) => b.refundPayment(id)),
    startCheckout: (input) => billing().then((b) => b.startCheckout(input)),
    closeCheckouts: (id) => billing().then((b) => b.closeCheckouts(id)),
    readLiveSubscription: (id) =>
      billing().then((b) => b.readLiveSubscription(id)),
    openPortal: (input) => billing().then((b) => b.openPortal(input)),
    readCallback: (input) => billing().then((b) => b.readCallback(input)),
    readSubscription: (id) => billing().then((b) => b.readSubscription(id)),
    listSubscriptions: (req) => billing().then((b) => b.listSubscriptions(req)),
    readPaidCheckout: (id) => billing().then((b) => b.readPaidCheckout(id)),
  };
}

export async function shouldEnableEmbeddedTestStripe(args: {
  readonly env: ApiWorkerEnv;
  readonly secretStore: ReturnType<typeof createApiSecretStore>;
  readonly apiOrigin: string | null;
}): Promise<boolean> {
  if (args.apiOrigin === null) return false;
  const explicit = readBillingTestProviderBinding(args.env);
  if (explicit === EMBEDDED_TEST_STRIPE_PROVIDER) return true;
  if (explicit !== null) return false;
  const stripeOrigin = (
    await args.secretStore.getOptional('STRIPE_API_ORIGIN')
  )?.readSecretValue();
  return stripeOrigin === undefined || stripeOrigin.trim().length === 0;
}

async function dispatchFallbackWebhook(
  app: DispatchableApp | null,
  env: ApiWorkerEnv,
  webhookRequest: Request
): Promise<Response> {
  if (app === null) return new Response(null, { status: 503 });
  const pending: Promise<unknown>[] = [];
  const res = await app.fetch(
    webhookRequest,
    env,
    toHonoExecutionContext({
      waitUntil: (promise) => {
        pending.push(promise);
      },
      passThroughOnException: () => undefined,
    })
  );
  await Promise.allSettled(pending);
  return res;
}

type SlotArgs = {
  readonly env: ApiWorkerEnv;
  readonly apiOrigin: string;
  readonly secretStore: ReturnType<typeof createApiSecretStore>;
  readonly openSqlClient: ServerEnv['openSqlClient'];
  readonly now: () => number;
  readonly log: Logger;
  readonly getApp: () => DispatchableApp | null;
};

type LoadedHost = Awaited<
  ReturnType<
    typeof import('./embedded-test-stripe')['createApiEmbeddedTestStripe']
  >
>;

function createHostLoader(
  args: SlotArgs,
  readDispatch: () => ((request: Request) => Promise<Response>) | null
): () => Promise<LoadedHost> {
  let cached: Promise<LoadedHost> | undefined;
  return () => {
    cached ??= import('./embedded-test-stripe')
      .then(({ createApiEmbeddedTestStripe }) =>
        createApiEmbeddedTestStripe({
          apiOrigin: args.apiOrigin,
          secretStore: args.secretStore,
          openSqlClient: () => args.openSqlClient({}),
          now: args.now,
          log: args.log,
          dispatchWebhook: (webhookRequest) => {
            const active = readDispatch();
            return active !== null
              ? active(webhookRequest)
              : dispatchFallbackWebhook(
                  args.getApp(),
                  args.env,
                  webhookRequest
                );
          },
        })
      )
      .catch((error: unknown) => {
        cached = undefined;
        throw error;
      });
    return cached;
  };
}

export function createEmbeddedTestStripeSlot(
  args: SlotArgs
): EmbeddedStripeRuntimeSlot {
  let activeDispatch: ((request: Request) => Promise<Response>) | null = null;
  const loadHost = createHostLoader(args, () => activeDispatch);
  return {
    providerModule: {
      provider: EMBEDDED_TEST_STRIPE_PROVIDER,
      mode: 'test',
      secrets: [],
      create: async () =>
        lazyBillingAdapter(
          EMBEDDED_TEST_STRIPE_PROVIDER,
          async () => (await loadHost()).billing
        ),
    },
    handleRequest: async (request, env, ctx) => {
      const host = await loadHost();
      const previous = activeDispatch;
      activeDispatch = (webhookRequest) => {
        const app = args.getApp();
        if (app === null) {
          return Promise.resolve(new Response(null, { status: 503 }));
        }
        return Promise.resolve(
          app.fetch(webhookRequest, env, toHonoExecutionContext(ctx))
        );
      };
      try {
        return await host.handleHostedRequest(request);
      } finally {
        activeDispatch = previous;
      }
    },
  };
}

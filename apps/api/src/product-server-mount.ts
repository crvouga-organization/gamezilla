import { createPushSender } from '@platform/web-push-server/push-sender';
import { isFeatureFlagEnabled } from '@product/app-config-shared/feature-flags';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { createServer } from '@product/app-root-server/create-server';
import { setOutboxDrainPreparation } from '@product/app-root-server/outbox-drain';
import { createServerHosts } from '@product/app-root-server/server-hosts';
import { registerTelemetryConsumers } from '@product/app-root-server/telemetry-consumers';
import { ApiSecretName } from '@product/app-root-shared/secret-names';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import {
  type AppSubServerDeps,
  appSubServerCore,
  productServerApp,
} from '@product/app-shell-server/app-sub-servers-core';
import { createDeferredGameServers } from '@product/app-shell-server/deferred-game-servers';
import { PUBLIC_QUESTIONS } from '@product/app-shell-shared/public-questions';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import published from '../contract-manifest.json';
import {
  assertRetainedContracts,
  publishedContracts,
  readerInventory,
  requireEditions,
} from './published-contracts';

function pushDelivery(env: ServerEnv): AppSubServerDeps['push'] {
  const overrides = env.featureFlags ?? {};
  if (!isFeatureFlagEnabled('push_notifications', { overrides })) return null;
  return {
    moderation: env.moderation.current,
    sender: createPushSender({
      ...env,
      contact: webOrigin(),
      secret: async () =>
        (
          await env.secrets.getRequired(ApiSecretName.authSecret)
        ).readSecretValue(),
    }),
  };
}

export async function mountProductApp(
  deps: Omit<AppSubServerDeps, 'push'> & { readonly serverEnv: ServerEnv }
) {
  const core = appSubServerCore({
    ...deps,
    push: pushDelivery(deps.serverEnv),
  });
  const deferred = createDeferredGameServers(deps, {
    loadModule: async () => {
      const loaded = await import('@product/app-shell-server/app-sub-servers');
      requireEditions(published.editions, readerInventory(loaded.TURN_GAMES));
      return loaded;
    },
  });
  const composed = composeSubServers([
    ...core.beforeGames,
    deferred.server,
    ...core.afterGames,
  ]);
  deferred.attach(composed.outboxConsumers, (servers) => {
    registerTelemetryConsumers(
      {
        telemetryEvents: servers.flatMap(
          (server) => server.telemetryEvents ?? []
        ),
        outboxConsumers: composed.outboxConsumers,
      },
      deps.serverEnv
    );
  });
  setOutboxDrainPreparation(deferred.prepare);
  const { APP: BOOT_APP } = await import(
    '@product/app-shell-shared/app-subs-boot'
  );
  const app = productServerApp(BOOT_APP);
  assertRetainedContracts(
    published,
    publishedContracts(await app.mutations(), app.queries)
  );
  return {
    app,
    servers: deferred.wrap(composed),
  };
}

export async function bootProductServer({
  serverEnv,
  billing,
  rooms,
}: Pick<AppSubServerDeps, 'rooms' | 'billing'> & {
  readonly serverEnv: ServerEnv;
}) {
  const hosts = createServerHosts();
  const mounted = await mountProductApp({
    serverEnv,
    billing,
    rooms,
    externalReads: hosts.externalReads.current,
  });
  const app = await createServer(serverEnv, {
    rooms,
    hosts,
    app: mounted.app,
    servers: mounted.servers,
    publicQuestions: PUBLIC_QUESTIONS,
  });
  return { app, hosts };
}

export { ingestBrowserTelemetrySample } from '@product/app-root-server/browser-telemetry-ingress';
export { verifyServerSession } from '@product/app-root-server/create-server';
export { createAppMuxHandler } from '@product/app-root-server/mux-dispatch';
export { resolveServerPubSubGrants } from '@product/app-root-server/mux-session';
export { toHonoExecutionContext } from './worker-execution-context';

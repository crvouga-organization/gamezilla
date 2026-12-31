import { createPushSender } from '@platform/web-push-server/push-sender';
import { isFeatureFlagEnabled } from '@product/app-config-shared/feature-flags';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { setOutboxDrainPreparation } from '@product/app-root-server/outbox-drain';
import { registerTelemetryConsumers } from '@product/app-root-server/telemetry-consumers';
import { ApiSecretName } from '@product/app-root-shared/secret-names';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import {
  type AppSubServerDeps,
  appSubServerCore,
  productServerApp,
} from '@product/app-shell-server/app-sub-servers-core';
import { createDeferredGameServers } from '@product/app-shell-server/deferred-game-servers';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';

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
  const deferred = createDeferredGameServers(deps);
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
  return {
    app: productServerApp(BOOT_APP),
    servers: deferred.wrap(composed),
  };
}

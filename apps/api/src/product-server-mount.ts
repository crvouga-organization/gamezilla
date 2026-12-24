import { composeSubServers } from '@product/app-module-shared/compose-server';
import { setOutboxDrainPreparation } from '@product/app-root-server/outbox-drain';
import { registerTelemetryConsumers } from '@product/app-root-server/telemetry-consumers';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import {
  type AppSubServerDeps,
  appSubServerCore,
  productServerApp,
} from '@product/app-shell-server/app-sub-servers-core';
import { createDeferredGameServers } from '@product/app-shell-server/deferred-game-servers';
import { APP as BOOT_APP } from '@product/app-shell-shared/app-subs-boot';

export function mountProductApp(
  deps: AppSubServerDeps & { readonly serverEnv: ServerEnv }
) {
  const core = appSubServerCore(deps);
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
  return {
    app: productServerApp(BOOT_APP),
    servers: deferred.wrap(composed),
  };
}

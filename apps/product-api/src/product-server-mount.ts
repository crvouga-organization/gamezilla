import { setOutboxDrainPreparation } from '@product/app-server/outbox-drain';
import { registerTelemetryConsumers } from '@product/app-server/telemetry-consumers';
import type { ServerEnv } from '@product/app-shared/server-env';
import {
  type AppSubServerDeps,
  appSubServerCore,
  productServerApp,
} from '@product/runtime-server/app-sub-servers-core';
import { createDeferredGameServers } from '@product/runtime-server/deferred-game-servers';
import { APP as BOOT_APP } from '@product/runtime-shared/app-subs-boot';
import { composeSubServers } from '@product/sub-shared/compose-server';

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

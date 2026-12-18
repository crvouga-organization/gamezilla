import { setOutboxDrainPreparation } from '@libs/app-root-server-ts/outbox-drain';
import { registerTelemetryConsumers } from '@libs/app-root-server-ts/telemetry-consumers';
import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';
import {
  type AppSubServerDeps,
  appSubServerCore,
  productServerApp,
} from '@libs/runtime-server-ts/app-sub-servers-core';
import { createDeferredGameServers } from '@libs/runtime-server-ts/deferred-game-servers';
import { APP as BOOT_APP } from '@libs/runtime-shared-ts/app-subs-boot';
import { composeSubServers } from '@libs/sub-shared-ts/compose-server';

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

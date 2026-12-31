import { defineOutboxPassOn } from '@platform/outbox-shared/define-consumer';
import type { ComposedSubServers } from '@product/app-module-shared/compose-server';
import type { ServerEnv } from '@product/app-root-shared/server-env';

export function registerTelemetryConsumers(
  servers: Pick<ComposedSubServers, 'telemetryEvents' | 'outboxConsumers'>,
  env: Pick<ServerEnv, 'deliverBusinessEvent'>
): void {
  const deliver = env.deliverBusinessEvent;
  if (deliver === undefined) return;
  for (const event of servers.telemetryEvents ?? []) {
    const id = `telemetry:${event.contract.name}:v${event.contract.version}`;
    if (servers.outboxConsumers.get(id) !== undefined) continue;
    servers.outboxConsumers.register(
      defineOutboxPassOn({
        id,
        delivery: 'background',
        unordered: true,
        on: event.outbox.message,
        passOn: (ctx, payload) =>
          deliver({
            contract: event.contract,
            event: payload,
            observedAtMs: ctx.clock.now(),
          }),
      })
    );
  }
}

import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';
import type { ComposedSubServers } from '@libs/sub-shared-ts/compose-server';
import { defineOutboxConsumer } from '@pkgs/outbox-shared-ts/define-consumer';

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
      defineOutboxConsumer({
        id,
        delivery: 'background',
        on: event.outbox.message,
        prepare: (ctx, payload) =>
          deliver({
            contract: event.contract,
            event: payload,
            observedAtMs: ctx.clock.now(),
          }),
        handler: () => Promise.resolve(undefined),
      })
    );
  }
}

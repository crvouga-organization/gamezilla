// @io-wall-ok network
import { createConsole } from '@platform/factory-shared/console';
import { assemble, type HostCapabilities } from './assembly';
import { createHandler } from './console-http';
import type { FactoryConfig } from './factory-config';

export function serveConsole(
  host: HostCapabilities,
  config: FactoryConfig
): string {
  const { env } = host;
  const wiring = assemble(
    {
      ...host,
      env: {
        ...env,
        FACTORY_REPOSITORY:
          env['FACTORY_CONSOLE_REPO'] ??
          env['FACTORY_REPOSITORY'] ??
          env['GITHUB_REPOSITORY'],
      },
    },
    config
  );
  const hostname = env['FACTORY_CONSOLE_HOST'] ?? '127.0.0.1';
  const server = Bun.serve({
    port: Number(env['FACTORY_CONSOLE_PORT'] ?? 4173),
    hostname,
    fetch: createHandler({
      console: createConsole(wiring, wiring.identity),
      token: env['CONSOLE_TOKEN'],
    }),
  });
  return `Factory console API: http://${hostname}:${server.port} (${wiring.identity.name})`;
}

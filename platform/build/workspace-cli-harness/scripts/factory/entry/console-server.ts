// @io-wall-ok network
import { createConsole } from '../app/console';
import { createHandler } from '../app/console-http';
import { type HostCapabilities, wire } from '../composition/wiring';

export function serveConsole(host: HostCapabilities): string {
  const { env } = host;
  const wiring = wire({
    ...host,
    env: {
      ...env,
      FACTORY_REPOSITORY:
        env['FACTORY_CONSOLE_REPO'] ??
        env['FACTORY_REPOSITORY'] ??
        env['GITHUB_REPOSITORY'],
    },
  });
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

// @io-wall-ok filesystem network
import { join } from 'node:path';

const SCRIPTS = [
  'contract-page',
  'contract-worker',
  'contract-shared-worker',
] as const;

export type ContractSite = { readonly url: string; readonly stop: () => void };

async function bundledScripts(): Promise<ReadonlyMap<string, string>> {
  const built = await Bun.build({
    entrypoints: SCRIPTS.map((name) => join(import.meta.dir, `${name}.ts`)),
    target: 'browser',
    format: 'esm',
  });
  if (!built.success) throw new AggregateError(built.logs, 'no contract page');
  const named = built.outputs.map(async (output) => {
    const [name = ''] = output.path.split('/').slice(-1);
    return [`/${name}`, await output.text()] as const;
  });
  return new Map(await Promise.all(named));
}

function contractPage(
  headers: Readonly<Record<string, string>> = {}
): Response {
  return new Response(Bun.file(join(import.meta.dir, 'contract-page.html')), {
    headers: { 'content-type': 'text/html', ...headers },
  });
}

const PAGES: ReadonlyMap<string, () => Response> = new Map([
  ['/', () => contractPage()],
  [
    '/without-storage',
    () => contractPage({ 'content-security-policy': 'sandbox allow-scripts' }),
  ],
  ['/elsewhere', () => new Response('elsewhere')],
]);

export async function serveContractSite(): Promise<ContractSite> {
  const scripts = await bundledScripts();
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: ({ url }) => {
      const { pathname } = new URL(url);
      const script = scripts.get(pathname.replace(/\.ts$/, '.js'));
      if (script === undefined)
        return PAGES.get(pathname)?.() ?? new Response(null, { status: 404 });
      return new Response(script, {
        headers: {
          'content-type': 'text/javascript',
          'access-control-allow-origin': '*',
        },
      });
    },
  });
  return {
    url: `http://localhost:${String(server.port)}/`,
    stop: () => void server.stop(true),
  };
}

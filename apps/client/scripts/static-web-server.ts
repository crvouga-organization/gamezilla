// @io-wall-ok network process environment
import { assert } from '@platform/assert-shared/singleton';
import { previewPort, startStaticServer } from './preview-listener';
import { stackReadyResponse } from './stack-ready';
import { isolationHeaders, openStaticSite } from './static-site';

const preferredPort = previewPort(process.env['STATIC_WEB_PORT']);
const apiProxyOrigin = (process.env['LOCAL_PREVIEW_API_ORIGIN'] ?? '').trim();
const serveStatic = openStaticSite();

async function proxyApi(req: Request): Promise<Response> {
  assert.ok(apiProxyOrigin.length > 0, 'LOCAL_PREVIEW_API_ORIGIN required');
  const inbound = new URL(req.url);
  const base = apiProxyOrigin.endsWith('/')
    ? apiProxyOrigin
    : `${apiProxyOrigin}/`;
  const target = new URL(`${inbound.pathname}${inbound.search}`, base);
  const method = req.method;
  const init: RequestInit = {
    method,
    headers: req.headers,
    redirect: 'manual',
  };
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    init.body = await req.arrayBuffer();
  }
  const upstream = await fetch(target, init);
  return new Response(upstream.body, {
    status: upstream.status,
    headers: isolationHeaders(inbound.pathname, upstream.headers),
  });
}

const server = startStaticServer(preferredPort, (req) => {
  const { pathname } = new URL(req.url);
  if (apiProxyOrigin.length > 0 && pathname.startsWith('/api/'))
    return proxyApi(req);
  if (pathname === '/ready') return stackReadyResponse();
  return serveStatic(pathname);
});
if (preferredPort > 0 && server.port !== preferredPort) {
  process.stderr.write(
    `[static-web-server] preferred :${String(preferredPort)} busy; using :${String(server.port)}\n`
  );
}

process.stdout.write(
  `[static-web-server] static web=${server.url.origin}` +
    (apiProxyOrigin.length > 0 ? ` api-proxy=${apiProxyOrigin}\n` : '\n')
);

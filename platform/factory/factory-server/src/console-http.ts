import type { Console } from '@platform/factory-shared/console';

export type HttpOptions = {
  readonly console: Console;
  readonly token?: string | undefined;
  readonly unconfigured?: string | undefined;
  readonly assets?: ((request: Request) => Promise<Response>) | undefined;
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  });

function sameText(left: string, right: string): boolean {
  let difference = left.length ^ right.length;
  for (let index = 0; index < left.length; index += 1)
    difference |= left.charCodeAt(index) ^ (right.charCodeAt(index) || 0);
  return difference === 0;
}

async function bodyOf(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

async function api(options: HttpOptions, request: Request, path: string) {
  const { console: desk, token, unconfigured } = options;
  if (
    token &&
    !sameText(request.headers.get('Authorization') ?? '', `Bearer ${token}`)
  )
    return json({ ok: false, error: 'A console token is required.' }, 401);
  if (unconfigured) return json({ ok: false, error: unconfigured }, 503);
  if (request.method === 'GET' && path === 'overview')
    return json(await desk.overview());
  if (request.method !== 'POST')
    return json({ ok: false, error: 'Not found.' }, 404);
  const reply = await desk.act(path, await bodyOf(request));
  return json(reply.body, reply.status);
}

export function createHandler(
  options: HttpOptions
): (request: Request) => Promise<Response> {
  return async (request) => {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/api/health')
      return json({ ok: true, name: options.console.identity.name });
    if (pathname.startsWith('/api/'))
      return api(options, request, pathname.slice('/api/'.length));
    if (options.assets) return options.assets(request);
    return json({ ok: false, error: 'Not found.' }, 404);
  };
}

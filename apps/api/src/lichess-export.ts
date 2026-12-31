import { globalHttpFetch } from '@platform/http-client-shared/global';
import type { HttpFetch } from '@platform/http-client-shared/types';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import {
  corsAllowedOriginsForEnv,
  corsHeadersForRequest,
} from './worker-route-responses';

async function failedExport(
  upstream: Response,
  headers: Headers
): Promise<Response> {
  const retry = upstream.headers.get('Retry-After');
  if (retry && upstream.status === 429) {
    headers.set('Retry-After', retry);
    headers.append('Access-Control-Expose-Headers', 'Retry-After');
  }
  await upstream.body?.cancel();
  const status = upstream.status < 400 ? 502 : upstream.status;
  return new Response(null, { status, headers });
}

export async function lichessExport(
  request: Request,
  env: ApiWorkerEnv,
  fetchExport: HttpFetch = globalHttpFetch
): Promise<Response> {
  const allowed = corsAllowedOriginsForEnv(env, request);
  const origin = request.headers.get('Origin');
  if (!origin || (allowed && !allowed.has(origin)))
    return new Response(null, { status: 403 });
  const headers = new Headers(corsHeadersForRequest(request, allowed));
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  const user = new URL(request.url).searchParams.get('user');
  if (!user || !/^[a-zA-Z0-9_-]{2,30}$/.test(user))
    return new Response(null, { status: 400, headers });
  const url =
    'https://lichess.org/api/games/user/' +
    user +
    '?pgnInJson=true&evals=false&opening=false&clocks=false';
  try {
    const upstream = await fetchExport(url, {
      headers: { Accept: 'application/x-ndjson', 'User-Agent': PRODUCT_NAME },
      redirect: 'manual',
      signal: request.signal,
    });
    if (!upstream.ok) return await failedExport(upstream, headers);
    headers.set('Content-Type', 'application/x-ndjson');
    return new Response(upstream.body, { headers });
  } catch {
    return new Response(null, { status: 502, headers });
  }
}

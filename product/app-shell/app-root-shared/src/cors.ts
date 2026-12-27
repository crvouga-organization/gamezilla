import type { MiddlewareHandler } from 'hono';
import { resolveWebClientOrigin } from './web-client-origin';

const EXPOSE_HEADERS = 'set-auth-token, traceparent, x-telemetry-share';
const ALLOW_METHODS = 'GET, HEAD, PUT, POST, PATCH, DELETE, OPTIONS';
const STANDARD_ALLOW_HEADERS = [
  'Authorization',
  'Cache-Control',
  'Content-Type',
  'Pragma',
  'traceparent',
  'tracestate',
  'x-anon-id',
  'x-sync-protocol',
] as const;
const DEFAULT_ALLOW_HEADERS = STANDARD_ALLOW_HEADERS.join(', ');
const PREFLIGHT_MAX_AGE_SECONDS = 86_400;

function mergeAllowedHeaders(requestHeaders: string): string {
  const seen = new Set<string>();
  const merged: string[] = [];
  const push = (name: string): void => {
    const trimmed = name.trim();
    if (trimmed.length === 0) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(trimmed);
  };
  for (const name of STANDARD_ALLOW_HEADERS) push(name);
  for (const name of requestHeaders.split(',')) push(name);
  return merged.join(', ');
}

export const MOBILE_APP_ORIGINS = [
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
] as const;

function normalizedOrigin(origin: string | null | undefined): string {
  return origin?.trim() ?? '';
}

function normalizedOriginBase(url: string): string | null {
  try {
    const trimmed = url.trim().replace(/\/$/, '');
    return new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`)
      .origin;
  } catch {
    return null;
  }
}

function apexVariant(origin: string): string | null {
  try {
    const u = new URL(origin);
    if (u.hostname.startsWith('www.')) {
      return `${u.protocol}//${u.hostname.slice(4)}${u.port ? `:${u.port}` : ''}`;
    }
    return null;
  } catch {
    return null;
  }
}

function safeWebClientOrigin(serverUrl: string): string | null {
  try {
    return resolveWebClientOrigin(serverUrl);
  } catch {
    return null;
  }
}

export function allowedCorsOriginsForServer(args: {
  readonly serverUrl: string | null;
  readonly protection: 'production' | 'standard' | string;
}): ReadonlySet<string> | null {
  if (args.protection !== 'production') return null;
  const allowed = new Set<string>(MOBILE_APP_ORIGINS);
  if (args.serverUrl !== null) {
    const apiOrigin = normalizedOriginBase(args.serverUrl);
    if (apiOrigin !== null) allowed.add(apiOrigin);
    const webOrigin = safeWebClientOrigin(args.serverUrl);
    if (webOrigin !== null) {
      allowed.add(webOrigin);
      const apex = apexVariant(webOrigin);
      if (apex !== null) allowed.add(apex);
    }
  }
  return allowed;
}

function originIsAllowed(
  origin: string,
  allowedOrigins: ReadonlySet<string> | null | undefined
): boolean {
  if (allowedOrigins === undefined || allowedOrigins === null) return true;
  return allowedOrigins.has(origin);
}

function corsHeadersForOrigin(
  origin: string | null | undefined,
  allowedOrigins?: ReadonlySet<string> | null
): Record<string, string> {
  const value = normalizedOrigin(origin);
  if (value.length > 0) {
    if (!originIsAllowed(value, allowedOrigins)) {
      return {
        'Access-Control-Expose-Headers': EXPOSE_HEADERS,
        Vary: 'Origin',
      };
    }
    return {
      'Access-Control-Allow-Origin': value,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Expose-Headers': EXPOSE_HEADERS,
      Vary: 'Origin',
    };
  }
  if (allowedOrigins !== undefined && allowedOrigins !== null) {
    return {
      'Access-Control-Expose-Headers': EXPOSE_HEADERS,
      Vary: 'Origin',
    };
  }
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': EXPOSE_HEADERS,
  };
}

export function corsHeadersForRequest(
  request: Request,
  allowedOrigins?: ReadonlySet<string> | null
): Record<string, string> {
  return corsHeadersForOrigin(request.headers.get('Origin'), allowedOrigins);
}

function writeCorsHeaders(
  headers: Headers,
  origin: string | null | undefined,
  allowedOrigins?: ReadonlySet<string> | null
): void {
  const value = normalizedOrigin(origin);
  if (value.length > 0) {
    if (originIsAllowed(value, allowedOrigins)) {
      headers.set('Access-Control-Allow-Origin', value);
      headers.set('Access-Control-Allow-Credentials', 'true');
    }
    headers.append('Vary', 'Origin');
  } else if (allowedOrigins === undefined || allowedOrigins === null) {
    headers.set('Access-Control-Allow-Origin', '*');
  } else {
    headers.append('Vary', 'Origin');
  }
  headers.set('Access-Control-Expose-Headers', EXPOSE_HEADERS);
}

function buildPreflightResponse(
  origin: string | null | undefined,
  requestHeaders: string | null | undefined,
  allowedOrigins?: ReadonlySet<string> | null
): Response {
  const value = normalizedOrigin(origin);
  if (value.length > 0 && !originIsAllowed(value, allowedOrigins)) {
    return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
  }
  const headers = new Headers();
  writeCorsHeaders(headers, origin, allowedOrigins);
  headers.set('Access-Control-Allow-Methods', ALLOW_METHODS);
  headers.set('Access-Control-Max-Age', String(PREFLIGHT_MAX_AGE_SECONDS));
  const requested = requestHeaders?.trim() ?? '';
  if (requested.length > 0) {
    headers.set('Access-Control-Allow-Headers', mergeAllowedHeaders(requested));
    headers.append('Vary', 'Access-Control-Request-Headers');
  } else {
    headers.set('Access-Control-Allow-Headers', DEFAULT_ALLOW_HEADERS);
  }
  return new Response(null, { status: 204, headers });
}

export function preflightResponse(
  request: Request,
  allowedOrigins?: ReadonlySet<string> | null
): Response {
  return buildPreflightResponse(
    request.headers.get('Origin'),
    request.headers.get('Access-Control-Request-Headers'),
    allowedOrigins
  );
}

export function createApiCors(
  allowedOrigins: ReadonlySet<string> | null = null
): MiddlewareHandler {
  return async (c, next) => {
    const origin = c.req.header('origin');

    if (c.req.method === 'OPTIONS') {
      return buildPreflightResponse(
        origin,
        c.req.header('Access-Control-Request-Headers'),
        allowedOrigins
      );
    }

    await next();

    if (c.res.status === 101) return;
    try {
      writeCorsHeaders(c.res.headers, origin, allowedOrigins);
    } catch {
      const res = c.res;
      const headers = new Headers(res.headers);
      writeCorsHeaders(headers, origin, allowedOrigins);
      c.res = undefined;
      const body =
        res.status === 204 || res.status === 205 || res.status === 304
          ? null
          : res.body;
      c.res = new Response(body, {
        status: res.status,
        statusText: res.statusText,
        headers,
      });
    }
    return;
  };
}

export const apiCors: MiddlewareHandler = createApiCors(null);

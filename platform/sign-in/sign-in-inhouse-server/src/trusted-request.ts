import type { Context } from 'hono';
import type { CreateAuthAppDeps } from './create-auth-app-types';

export function fromTrustedOrigin(
  c: Context,
  deps: CreateAuthAppDeps
): boolean {
  const origin = c.req.header('origin');
  return origin === undefined || deps.trustedOrigins.includes(origin);
}

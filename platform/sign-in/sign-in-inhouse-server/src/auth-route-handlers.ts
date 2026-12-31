import type { Context } from 'hono';
import type { AuthAppCtx, CreateAuthAppDeps } from './create-auth-app-types';
import { endSessions } from './end-sessions';
import { IdentityRepository } from './identity-repository';
import { IdpRepository } from './idp-repository';
import { fieldOf } from './json-record';
import { respondWithSession } from './session-answer';

export function readBearer(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (match === null) return null;
  const token = match[1]?.trim() ?? '';
  return token.length > 0 ? token : null;
}

export function repo(deps: CreateAuthAppDeps): IdpRepository {
  return new IdpRepository(
    deps.getSql(),
    deps.clock,
    deps.createId,
    deps.secret
  );
}

export function identityRepo(deps: CreateAuthAppDeps): IdentityRepository {
  return new IdentityRepository(deps.getSql(), deps.clock, deps.createId);
}

export function readStringField(raw: unknown, key: string): string {
  const value = fieldOf(raw, key);
  return typeof value === 'string' ? value : '';
}

export async function bearerUserId(
  c: Context,
  deps: CreateAuthAppDeps
): Promise<string | null> {
  const token = readBearer(c.req.header('authorization'));
  if (token === null) return null;
  const found = await repo(deps).findSessionByToken(token);
  return found?.user.id ?? null;
}

export async function handleSessionExchange(
  c: Context,
  ctx: AuthAppCtx
): Promise<Response> {
  const raw: unknown = await c.req.json().catch(() => null);
  const code = readStringField(raw, 'code');
  if (code.length === 0) {
    return c.json({ error: 'missing_code' }, 400);
  }
  const userId = await repo(ctx.deps).consumeExchangeCode(code);
  if (userId === null) {
    return c.json({ error: 'invalid_code' }, 400);
  }
  return await respondWithSession(c, ctx.deps, userId);
}

export async function handleGetSession(
  c: Context,
  ctx: AuthAppCtx
): Promise<Response> {
  const token = readBearer(c.req.header('authorization'));
  if (token === null) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  const found = await repo(ctx.deps).findSessionByToken(token);
  if (found === null) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return c.json(
    {
      user: found.user,
      expiresAt: found.session.expires_at,
      authenticatedAt: found.session.created_at,
    },
    200
  );
}

export async function handleSignOut(
  c: Context,
  ctx: AuthAppCtx
): Promise<Response> {
  const token = readBearer(c.req.header('authorization'));
  if (token !== null) {
    await repo(ctx.deps).deleteSessionByToken(token);
  }
  return c.json({ ok: true }, 200);
}

export async function handleSignOutAll(
  c: Context,
  ctx: AuthAppCtx
): Promise<Response> {
  const userId = await bearerUserId(c, ctx.deps);
  if (userId === null) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  await endSessions(ctx.deps, userId);
  return c.json({ ok: true }, 200);
}

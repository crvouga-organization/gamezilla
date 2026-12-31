import { AUTH_SET_TOKEN_HEADER } from '@platform/sign-in-inhouse-shared/auth-constants';
import type { Context } from 'hono';
import type { CreateAuthAppDeps } from './create-auth-app-types';
import { whileHoldingUser } from './held-user';

type SessionUserJson = {
  readonly id: string;
  readonly email: string | null;
  readonly name: string | null;
  readonly image: string | null;
};

function sessionJson(
  user: SessionUserJson,
  token: string,
  expiresAtMs: number,
  authenticatedAtMs: number
): {
  readonly token: string;
  readonly expiresAt: string;
  readonly authenticatedAt: string;
  readonly user: SessionUserJson;
} {
  return {
    token,
    expiresAt: new Date(expiresAtMs).toISOString(),
    authenticatedAt: new Date(authenticatedAtMs).toISOString(),
    user,
  };
}

export type OpenedSession = {
  readonly user: SessionUserJson;
  readonly session: { readonly token: string; readonly expiresAtMs: number };
};

export function answerWithSession(
  c: Context,
  deps: CreateAuthAppDeps,
  { user, session }: OpenedSession,
  more: { readonly recoveryCode?: string } = {}
): Response {
  c.header(AUTH_SET_TOKEN_HEADER, session.token);
  return c.json(
    {
      ...sessionJson(
        user,
        session.token,
        session.expiresAtMs,
        deps.clock.now()
      ),
      ...more,
    },
    200
  );
}

export async function respondWithSession(
  c: Context,
  deps: CreateAuthAppDeps,
  userId: string
): Promise<Response> {
  const opened = await whileHoldingUser(deps, userId, async (users, user) => ({
    user,
    session: await users.createSession(user.id, deps.sessionLifetimeMs),
  }));
  if (opened === null) {
    return c.json({ error: 'user_missing' }, 400);
  }
  return answerWithSession(c, deps, opened);
}

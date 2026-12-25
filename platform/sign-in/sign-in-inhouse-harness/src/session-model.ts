import { AUTH_SESSION_TTL_MS } from '@platform/sign-in-inhouse-shared/auth-constants';
import type { AuthModel } from './model';

export function startSession(
  model: AuthModel,
  actorId: string,
  session: {
    readonly userId: string;
    readonly token: string;
    readonly nowMs: number;
  }
): void {
  model.sessions.set(actorId, {
    userId: session.userId,
    token: session.token,
    expiresAtMs: session.nowMs + AUTH_SESSION_TTL_MS,
  });
}

export function endToken(model: AuthModel, token: string): void {
  for (const [actorId, session] of model.sessions) {
    if (session.token === token) model.sessions.delete(actorId);
  }
}

export function endUserSessions(model: AuthModel, userId: string): void {
  for (const [actorId, session] of model.sessions) {
    if (session.userId === userId) model.sessions.delete(actorId);
  }
}

export function expectedUser(
  model: AuthModel,
  actorId: string,
  nowMs: number
): string | null {
  const session = model.sessions.get(actorId);
  if (session === undefined || session.expiresAtMs <= nowMs) return null;
  return session.userId;
}

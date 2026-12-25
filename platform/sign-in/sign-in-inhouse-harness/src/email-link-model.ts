import {
  AUTH_EMAIL_LINK_REQUEST_LIMIT,
  AUTH_EMAIL_LINK_TTL_MS,
  AUTH_EMAIL_LINK_WINDOW_MS,
} from '@platform/sign-in-inhouse-shared/auth-constants';
import type { AuthModel, ModelEmailLink, SeenIdentity } from './model';

const ADDRESS_MAX_LENGTH = 254;
const ADDRESS_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function mailboxAddress(typed: string): string | null {
  const address = typed.trim().toLowerCase();
  return address.length <= ADDRESS_MAX_LENGTH && ADDRESS_SHAPE.test(address)
    ? address
    : null;
}

export function mailboxIdentity(email: string): SeenIdentity {
  return {
    provider: 'email',
    sub: email,
    email,
    verified: true,
    isPrivate: false,
  };
}

export function admitEmailLinkRequest(
  model: AuthModel,
  email: string,
  nowMs: number
): boolean {
  const known = model.emailLinkRequests.get(email);
  const lapsed =
    known === undefined ||
    known.windowStartedAtMs <= nowMs - AUTH_EMAIL_LINK_WINDOW_MS;
  const next = lapsed
    ? { windowStartedAtMs: nowMs, count: 1 }
    : { ...known, count: known.count + 1 };
  model.emailLinkRequests.set(email, next);
  return next.count <= AUTH_EMAIL_LINK_REQUEST_LIMIT;
}

export function issueEmailLink(
  model: AuthModel,
  token: string,
  link: Omit<ModelEmailLink, 'expiresAtMs' | 'spent'> & {
    readonly nowMs: number;
  }
): void {
  model.emailLinks.set(token, {
    email: link.email,
    pendingToken: link.pendingToken,
    expiresAtMs: link.nowMs + AUTH_EMAIL_LINK_TTL_MS,
    spent: false,
  });
}

export function spendEmailLink(
  model: AuthModel,
  token: string,
  nowMs: number
): ModelEmailLink | null {
  const link = model.emailLinks.get(token);
  if (link === undefined) return null;
  const works = !link.spent && link.expiresAtMs > nowMs;
  link.spent = true;
  return works ? link : null;
}

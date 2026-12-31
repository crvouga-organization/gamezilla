import type { AuthErrorCode } from '@platform/sign-in-shared/auth-error-code';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { SignInMethodId } from '@platform/sign-in-shared/sign-in-method';

export type SeenIdentity = {
  readonly provider: SignInMethodId;
  readonly sub: string;
  readonly email: string | null;
  readonly verified: boolean;
  readonly isPrivate: boolean;
};

export type ModelIdentity = SeenIdentity & { readonly userId: string };

export type Prediction =
  | { readonly kind: 'existing'; readonly userId: string }
  | { readonly kind: 'new' }
  | { readonly kind: 'linked'; readonly userIds: readonly string[] }
  | {
      readonly kind: 'link_required';
      readonly targetUserIds: readonly string[];
    }
  | {
      readonly kind: 'error';
      readonly code: AuthErrorCode;
      readonly provesAccount?: true;
    };

export type ModelEmailLink = {
  readonly email: string;
  readonly expiresAtMs: number;
  readonly pendingToken: string | null;
  spent: boolean;
};

export type AuthModel = {
  readonly emailLinks: Map<string, ModelEmailLink>;
  readonly emailLinkRequests: Map<
    string,
    { windowStartedAtMs: number; count: number }
  >;
  readonly identities: Map<string, ModelIdentity>;
  readonly users: Set<string>;
  readonly recoveryCodes: Map<string, string>;
  readonly sessions: Map<
    string,
    { userId: string; expiresAtMs: number; token: string }
  >;
  readonly pendings: Map<
    string,
    { targetUserId: string; identity: SeenIdentity; expiresAtMs: number }
  >;
};

export function createAuthModel(): AuthModel {
  return {
    emailLinks: new Map(),
    emailLinkRequests: new Map(),
    identities: new Map(),
    users: new Set(),
    recoveryCodes: new Map(),
    sessions: new Map(),
    pendings: new Map(),
  };
}

export function identityKey(provider: string, sub: string): string {
  return `${provider}|${sub}`;
}

export function identitiesOf(
  model: AuthModel,
  userId: string
): ModelIdentity[] {
  return [...model.identities.values()].filter((row) => row.userId === userId);
}

function hasProvider(
  model: AuthModel,
  userId: string,
  provider: SignInMethodId
): boolean {
  return identitiesOf(model, userId).some((row) => row.provider === provider);
}

function candidates(model: AuthModel, seen: SeenIdentity): ModelIdentity[] {
  if (seen.email === null || seen.isPrivate) return [];
  return [...model.identities.values()].filter(
    (row) =>
      !row.isPrivate &&
      row.email === seen.email &&
      !hasProvider(model, row.userId, seen.provider)
  );
}

export function predictSignIn(
  model: AuthModel,
  seen: SeenIdentity
): Prediction {
  const known = model.identities.get(identityKey(seen.provider, seen.sub));
  if (known !== undefined) return { kind: 'existing', userId: known.userId };
  const matches = candidates(model, seen);
  if (matches.length === 0) return { kind: 'new' };
  const verified = matches.filter((row) => row.verified);
  if (seen.verified && verified.length > 0) {
    return { kind: 'linked', userIds: verified.map((row) => row.userId) };
  }
  return {
    kind: 'link_required',
    targetUserIds: matches.map((row) => row.userId),
  };
}

export function predictLink(
  model: AuthModel,
  userId: string,
  seen: SeenIdentity
): Prediction {
  const known = model.identities.get(identityKey(seen.provider, seen.sub));
  if (known !== undefined) {
    return known.userId === userId
      ? { kind: 'existing', userId }
      : { kind: 'error', code: AUTH_ERROR.identityAlreadyLinked };
  }
  if (hasProvider(model, userId, seen.provider)) {
    return { kind: 'error', code: AUTH_ERROR.providerAlreadyLinked };
  }
  return { kind: 'linked', userIds: [userId] };
}

function provenInVain(code: AuthErrorCode): Prediction {
  return { kind: 'error', code, provesAccount: true };
}

export function predictConfirm(
  model: AuthModel,
  token: string,
  prover: SeenIdentity,
  nowMs: number
): Prediction {
  const pending = model.pendings.get(token);
  if (pending === undefined || pending.expiresAtMs <= nowMs) {
    return { kind: 'error', code: AUTH_ERROR.expired };
  }
  const known = model.identities.get(identityKey(prover.provider, prover.sub));
  if (known === undefined || known.userId !== pending.targetUserId) {
    return { kind: 'error', code: AUTH_ERROR.linkMismatch };
  }
  const parked = pending.identity;
  const owner = model.identities.get(identityKey(parked.provider, parked.sub));
  if (owner !== undefined) {
    return owner.userId === known.userId
      ? { kind: 'existing', userId: known.userId }
      : provenInVain(AUTH_ERROR.identityAlreadyLinked);
  }
  if (hasProvider(model, known.userId, parked.provider)) {
    return provenInVain(AUTH_ERROR.providerAlreadyLinked);
  }
  return { kind: 'linked', userIds: [known.userId] };
}

export function attachIdentity(
  model: AuthModel,
  userId: string,
  seen: SeenIdentity
): void {
  model.users.add(userId);
  model.identities.set(identityKey(seen.provider, seen.sub), {
    ...seen,
    userId,
  });
}

export function refreshIdentity(model: AuthModel, seen: SeenIdentity): void {
  const key = identityKey(seen.provider, seen.sub);
  const known = model.identities.get(key);
  if (known !== undefined)
    model.identities.set(key, { ...seen, userId: known.userId });
}

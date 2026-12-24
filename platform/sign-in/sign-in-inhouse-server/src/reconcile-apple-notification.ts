import { IDP_PROVIDER_APPLE } from '@platform/sign-in-inhouse-shared/auth-constants';
import type { AfterUserChangeCommitted } from '@platform/sign-in-shared/auth-provider-module';
import type { Reconcile } from '@platform/notification-adapter-shared/notification-route';
import type { AppleNotification } from './apple-notifications';
import type { CreateAuthAppDeps } from './create-auth-app-types';
import { IdentityRepository } from './identity-repository';
import { IdpRepository, isoFromMs } from './idp-repository';
import { syncUserProfile } from './user-profile-sync';

type ApplyResult =
  | {
      readonly result: 'applied';
      readonly afterCommit: AfterUserChangeCommitted | null;
    }
  | { readonly result: 'replayed' | 'unknown_identity' };

async function apply(
  deps: CreateAuthAppDeps,
  event: AppleNotification
): Promise<ApplyResult> {
  return await deps.getSql().transaction(async (tx) => {
    const { clock, createId, secret } = deps;
    const identities = new IdentityRepository(tx, clock, createId);
    const users = new IdpRepository(tx, clock, createId, secret);
    const nowMs = clock.now();
    const happenedAt = isoFromMs(Math.min(event.happenedAtMs ?? nowMs, nowMs));
    const seen = await identities.seenEvent({
      provider: IDP_PROVIDER_APPLE,
      jti: event.jti,
      type: event.type,
      providerUserId: event.sub,
      happenedAt,
    });
    if (seen) return { result: 'replayed' };
    const identity = await identities.find(IDP_PROVIDER_APPLE, event.sub);
    if (identity === null) return { result: 'unknown_identity' };
    if (event.type === 'consent-revoked') {
      await users.deleteSessionsForUser(identity.userId);
      return { result: 'applied', afterCommit: null };
    }
    if (event.type === 'account-delete') {
      await identities.removeIdentity(IDP_PROVIDER_APPLE, event.sub);
      const left = await identities.listForUser(identity.userId);
      if (left.length === 0) await users.deleteSessionsForUser(identity.userId);
      else
        await syncUserProfile({ users, identities, userId: identity.userId });
    } else {
      await identities.setForwarding({
        provider: IDP_PROVIDER_APPLE,
        providerUserId: event.sub,
        forwarding: event.type === 'email-enabled',
        happenedAt,
      });
    }
    const afterCommit =
      (await deps.onUserChanged?.(identity.userId, tx)) ?? null;
    return { result: 'applied', afterCommit };
  });
}

type AppleNotificationOutcome = ApplyResult['result'];

export type ReconcileAppleNotification = Reconcile<
  AppleNotification,
  AppleNotificationOutcome
>;

export function reconcileAppleNotification(
  deps: CreateAuthAppDeps
): ReconcileAppleNotification {
  return async (event) => {
    const applied = await apply(deps, event);
    if (applied.result === 'applied') await applied.afterCommit?.();
    return applied.result;
  };
}

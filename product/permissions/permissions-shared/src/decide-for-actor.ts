import type { Decision } from '@platform/policy-shared/decision';
import { decide, decideLimit } from '@platform/policy-shared/decision';
import type { FactPredicate, Facts } from '@platform/policy-shared/facts';
import type { PolicyVersion } from '@platform/policy-shared/policy';
import { policyAt } from '@platform/policy-shared/policy';
import {
  quotasOf,
  resolveRoleClosure,
  resolveSubject,
} from '@platform/policy-shared/resolve';
import { ENTITLEMENT, PURCHASE, resolveAccessFacts } from './access-facts';
import type { AccessScope } from './access-scope';
import type {
  AppGrantKey,
  AppLimit,
  AppPolicyKey,
  AppQuota,
} from './permission-catalog';
import { OFFER_BENEFITS, PERMISSION } from './permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from './permission-policy';
import type {
  AccessIdentity,
  AccessReader,
  AccessSnapshot,
} from './read-access';
import { readAccess, readAccessForPolicy } from './read-access';
import { resolveScopedSubject } from './resource-roles';

const SUBSCRIPTION_FACT_KEYS: ReadonlySet<string> = new Set([
  ENTITLEMENT,
  PURCHASE,
]);

function predicateUsesSubscription(when: FactPredicate | undefined): boolean {
  if (when === undefined || when === 'always') return false;
  return Object.keys(when).some((key) => SUBSCRIPTION_FACT_KEYS.has(key));
}

function policyNeedsSubscriptionForKeys(
  policy: PolicyVersion<AppPolicyKey, AppLimit>,
  keys: readonly AppGrantKey[]
): boolean {
  const wanted = new Set<string>(keys);
  for (const restriction of Object.values(policy.restrictions ?? {})) {
    if (
      predicateUsesSubscription(restriction.when) &&
      restriction.deny.some((key) => wanted.has(key))
    ) {
      return true;
    }
  }
  for (const [roleId, spec] of Object.entries(policy.roles)) {
    if (!predicateUsesSubscription(spec.when)) continue;
    for (const closed of resolveRoleClosure(policy, [roleId])) {
      const permissions = policy.roles[closed]?.permissions ?? [];
      if (permissions.some((permission) => wanted.has(permission))) {
        return true;
      }
    }
  }
  return false;
}

export function decideGrant(args: {
  readonly actorId: string;
  readonly policy: PolicyVersion<AppPolicyKey, AppLimit>;
  readonly facts: Facts;
  readonly key: AppGrantKey;
  readonly scope?: AccessScope | undefined;
}): Decision {
  return decide(args.policy, resolveScopedSubject(args), args.key);
}

const RESOURCE_POLICY = policyAt(DEFAULT_PERMISSION_POLICY, 0);

export type OfferBenefit = (typeof OFFER_BENEFITS)[number];

export function offerBenefits(
  policy: PolicyVersion<AppPolicyKey, AppLimit>,
  facts: Facts = {}
): readonly OfferBenefit[] {
  const actorId =
    typeof facts['accountId'] === 'string' ? facts['accountId'] : '';
  const preview = (
    key: OfferBenefit | typeof PERMISSION.billingSubscribe,
    state: 'active' | 'none'
  ) =>
    decideGrant({
      policy,
      actorId,
      key,
      scope: { person: { relation: 'self' } },
      facts: {
        ...facts,
        auth: 'verified',
        [ENTITLEMENT]: state,
        [PURCHASE]: state === 'active' ? 'live' : 'none',
      },
    });
  if (
    facts['auth'] === 'anonymous' &&
    !preview(PERMISSION.billingSubscribe, 'none').allowed
  )
    return [];
  return OFFER_BENEFITS.filter(
    (key) => preview(key, 'active').allowed && !preview(key, 'none').allowed
  );
}

export function decideResourceGrant(args: {
  readonly actorId: string;
  readonly key: AppGrantKey;
  readonly scope: AccessScope;
}): Decision {
  return decideGrant({
    actorId: args.actorId,
    policy: RESOURCE_POLICY,
    facts: {},
    key: args.key,
    scope: args.scope,
  });
}

export async function decideForActor(
  db: AccessReader,
  args: {
    readonly identity: AccessIdentity;
    readonly key: AppGrantKey;
    readonly nowMs: number;
    readonly clientAtMs: number;
    readonly scope?: AccessScope | undefined;
  }
): Promise<Decision> {
  const access = await readAccessForPolicy(
    db,
    args.identity,
    args.nowMs,
    (rootPolicy) =>
      policyNeedsSubscriptionForKeys(policyAt(rootPolicy, args.clientAtMs), [
        args.key,
      ])
  );
  const policy = policyAt(access.policy, args.clientAtMs);
  return decideGrant({
    actorId: args.identity.actorId,
    policy,
    facts: access.facts,
    key: args.key,
    scope: args.scope,
  });
}

export async function decideGrantsForActor(
  db: AccessReader,
  args: {
    readonly identity: AccessIdentity;
    readonly keys: readonly AppGrantKey[];
    readonly nowMs: number;
    readonly clientAtMs: number;
    readonly scope?: AccessScope | undefined;
  }
): Promise<readonly AppGrantKey[]> {
  if (args.keys.length === 0) return [];
  const access = await readAccessForPolicy(
    db,
    args.identity,
    args.nowMs,
    (rootPolicy) =>
      policyNeedsSubscriptionForKeys(
        policyAt(rootPolicy, args.clientAtMs),
        args.keys
      )
  );
  const policy = policyAt(access.policy, args.clientAtMs);
  return args.keys.filter(
    (key) =>
      decideGrant({
        actorId: args.identity.actorId,
        policy,
        facts: access.facts,
        key,
        scope: args.scope,
      }).allowed
  );
}

export function decideLimitFromAccess(
  access: AccessSnapshot,
  args: {
    readonly limit: AppLimit;
    readonly used: number;
    readonly clientAtMs: number;
  }
): Decision {
  const policy = policyAt(access.policy, args.clientAtMs);
  const subject = resolveSubject(policy, access.facts, []);
  return decideLimit(policy, subject, args.limit, args.used);
}

export async function decideLimitForActor(
  db: AccessReader,
  args: {
    readonly identity: AccessIdentity;
    readonly limit: AppLimit;
    readonly used: number;
    readonly nowMs: number;
    readonly clientAtMs: number;
  }
): Promise<Decision> {
  const access = await readAccess(db, args.identity, args.nowMs);
  return decideLimitFromAccess(access, args);
}

export async function quotaLimitForActor(
  db: AccessReader,
  args: {
    readonly identity: AccessIdentity;
    readonly quota: AppQuota;
    readonly nowMs: number;
    readonly clientAtMs: number;
  }
): Promise<number | null> {
  const access = await readAccess(db, args.identity, args.nowMs);
  const policy = policyAt(access.policy, args.clientAtMs);
  const subject = resolveSubject(policy, access.facts);
  const grant = quotasOf(policy, subject).get(args.quota);
  if (grant !== undefined) return grant.limit;
  const fallback = quotasOf(
    DEFAULT_PERMISSION_POLICY,
    resolveSubject(DEFAULT_PERMISSION_POLICY, access.facts)
  ).get(args.quota);
  return fallback === undefined ? null : fallback.limit;
}

export type ScopedDecider = (
  key: AppGrantKey,
  scope?: AccessScope | undefined
) => Decision;

export function mightAllowDefaultGrant(args: {
  readonly identity: AccessIdentity;
  readonly key: AppGrantKey;
  readonly nowMs: number;
  readonly scope?: AccessScope | undefined;
}): boolean {
  const signedIn = !args.identity.isAnon && args.identity.accountId !== null;
  const facts = resolveAccessFacts({
    signedIn,
    accountId: args.identity.accountId,
    ...(args.identity.synthetic === undefined
      ? {}
      : { synthetic: args.identity.synthetic }),
    subscription: null,
    nowMs: args.nowMs,
    graceMs: 0,
    confirmedAtMs: args.nowMs,
    billingEnabled: false,
  });
  return decideGrant({
    actorId: args.identity.actorId,
    policy: policyAt(DEFAULT_PERMISSION_POLICY, args.nowMs),
    facts,
    key: args.key,
    scope: args.scope,
  }).allowed;
}

export async function scopedDeciderForActor(
  db: AccessReader,
  args: {
    readonly identity: AccessIdentity;
    readonly nowMs: number;
    readonly clientAtMs: number;
  }
): Promise<ScopedDecider> {
  const access = await readAccess(db, args.identity, args.nowMs);
  const policy = policyAt(access.policy, args.clientAtMs);
  return (key, scope) =>
    decideGrant({
      actorId: args.identity.actorId,
      policy,
      facts: access.facts,
      key,
      scope,
    });
}

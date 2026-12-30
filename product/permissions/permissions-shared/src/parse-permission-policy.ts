import type { FactPredicate } from '@platform/policy-shared/facts';
import { parsePolicy } from '@platform/policy-shared/parse';
import type {
  PermissionPolicy,
  PolicyVersion,
} from '@platform/policy-shared/policy';
import { ENTITLEMENT } from './access-facts';
import {
  ACTION,
  type AppLimit,
  type AppPolicyKey,
  LIMIT,
  PERMISSION,
  ROLE,
} from './permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from './permission-policy';

const POLICY_KEYS: ReadonlySet<string> = new Set([
  ...Object.values(PERMISSION),
  ...Object.values(ACTION),
]);
const LIMIT_KEYS: ReadonlySet<string> = new Set(Object.values(LIMIT));

function isPolicyKey(value: string): value is AppPolicyKey {
  return POLICY_KEYS.has(value);
}

function isAppLimit(value: string): value is AppLimit {
  return LIMIT_KEYS.has(value);
}

const PARSED_STRING_CACHE_MAX = 8;
const parsedStringPolicyCache = new Map<
  string,
  PermissionPolicy<AppPolicyKey, AppLimit>
>();
const parsedObjectPolicyCache = new WeakMap<
  object,
  PermissionPolicy<AppPolicyKey, AppLimit>
>();

function coerceJsonValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function validatePermissionPolicy(raw: unknown) {
  return parsePolicy(coerceJsonValue(raw), {
    isPermission: isPolicyKey,
    isLimit: isAppLimit,
  });
}

function upgradePredicates<T extends { readonly when?: FactPredicate }>(
  entries: Readonly<Record<string, T>>
): Readonly<Record<string, T>> {
  return Object.fromEntries(
    Object.entries(entries).map(([key, entry]) => {
      const when = entry.when;
      if (!when || when === 'always' || !('membership' in when))
        return [key, entry];
      const { membership, ...other } = when;
      return [key, { ...entry, when: { [ENTITLEMENT]: membership, ...other } }];
    })
  );
}

const PREVIOUS_ROLES = new Map<string, string>([
  ['plan:guest', ROLE.guest],
  ['plan:free', ROLE.account],
  ['plan:paid', ROLE.entitled],
]);

function upgradeRoles(roles: PolicyVersion<AppPolicyKey, AppLimit>['roles']) {
  const upgraded = { ...upgradePredicates(roles) };
  for (const [previous, current] of PREVIOUS_ROLES) {
    const prior = upgraded[previous];
    if (prior) {
      upgraded[current] ??= prior;
      delete upgraded[previous];
    }
  }
  for (const [name, role] of Object.entries(upgraded)) {
    if (role.grants) {
      upgraded[name] = {
        ...role,
        grants: role.grants.map((id) => PREVIOUS_ROLES.get(id) ?? id),
      };
    }
  }
  return upgraded;
}

function shareAccountLimits(stored: PolicyVersion<AppPolicyKey, AppLimit>) {
  const version = {
    ...stored,
    roles: upgradeRoles(stored.roles),
    ...(stored.restrictions
      ? { restrictions: upgradePredicates(stored.restrictions) }
      : {}),
  };
  const account = version.roles[ROLE.account];
  const entitled = version.roles[ROLE.entitled];
  if (!account || !entitled) return version;
  return {
    ...version,
    roles: {
      ...version.roles,
      [ROLE.entitled]: {
        ...entitled,
        limits: account.limits ?? {},
        quotas: account.quotas ?? {},
      },
    },
  };
}

function parseValidatedOrDefault(
  raw: unknown
): PermissionPolicy<AppPolicyKey, AppLimit> {
  const result = validatePermissionPolicy(raw);
  if (!result.ok) return DEFAULT_PERMISSION_POLICY;
  const { policy } = result;
  return {
    ...shareAccountLimits(policy),
    ...(policy.history
      ? { history: policy.history.map(shareAccountLimits) }
      : {}),
  };
}

function parseCachedStringPolicy(
  raw: string
): PermissionPolicy<AppPolicyKey, AppLimit> {
  const cached = parsedStringPolicyCache.get(raw);
  if (cached !== undefined) return cached;
  const policy = parseValidatedOrDefault(raw);
  if (parsedStringPolicyCache.size >= PARSED_STRING_CACHE_MAX) {
    const oldest = parsedStringPolicyCache.keys().next().value;
    if (oldest !== undefined) parsedStringPolicyCache.delete(oldest);
  }
  parsedStringPolicyCache.set(raw, policy);
  return policy;
}

function parseCachedObjectPolicy(
  raw: object
): PermissionPolicy<AppPolicyKey, AppLimit> {
  const cached = parsedObjectPolicyCache.get(raw);
  if (cached !== undefined) return cached;
  const policy = parseValidatedOrDefault(raw);
  parsedObjectPolicyCache.set(raw, policy);
  return policy;
}

export function parsePermissionPolicy(
  raw: unknown
): PermissionPolicy<AppPolicyKey, AppLimit> {
  if (raw === null || raw === undefined) return DEFAULT_PERMISSION_POLICY;
  if (typeof raw === 'string') return parseCachedStringPolicy(raw);
  if (typeof raw === 'object') return parseCachedObjectPolicy(raw);
  return parseValidatedOrDefault(raw);
}

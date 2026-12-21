import { parsePolicy } from '@pkgs/permissions-shared-ts/parse';
import type { PermissionPolicy } from '@pkgs/permissions-shared-ts/policy';

import {
  ACTION,
  type AppLimit,
  type AppPolicyKey,
  LIMIT,
  PERMISSION,
} from './permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from './permission-policy';

const POLICY_KEYS: readonly string[] = [
  ...Object.values(PERMISSION),
  ...Object.values(ACTION),
];
const LIMIT_KEYS: readonly string[] = Object.values(LIMIT);

function isPolicyKey(value: string): value is AppPolicyKey {
  return POLICY_KEYS.includes(value);
}

function isAppLimit(value: string): value is AppLimit {
  return LIMIT_KEYS.includes(value);
}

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

const POLICY_CACHE_MAX = 16;
const parsedPolicyCache = new Map<
  string,
  PermissionPolicy<AppPolicyKey, AppLimit>
>();

export function parsePermissionPolicy(
  raw: unknown
): PermissionPolicy<AppPolicyKey, AppLimit> {
  if (typeof raw === 'string') {
    const cached = parsedPolicyCache.get(raw);
    if (cached !== undefined) return cached;
  }
  const result = validatePermissionPolicy(raw);
  const policy = result.ok ? result.policy : DEFAULT_PERMISSION_POLICY;
  if (typeof raw === 'string') {
    if (parsedPolicyCache.size >= POLICY_CACHE_MAX) {
      const oldest = parsedPolicyCache.keys().next().value;
      if (oldest !== undefined) parsedPolicyCache.delete(oldest);
    }
    parsedPolicyCache.set(raw, policy);
  }
  return policy;
}

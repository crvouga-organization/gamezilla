import { parsePolicy } from '@platform/permissions-shared/parse';
import type { PermissionPolicy } from '@platform/permissions-shared/policy';

import {
  ACTION,
  type AppLimit,
  type AppPolicyKey,
  LIMIT,
  PERMISSION,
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

function parseValidatedOrDefault(
  raw: unknown
): PermissionPolicy<AppPolicyKey, AppLimit> {
  const result = validatePermissionPolicy(raw);
  return result.ok ? result.policy : DEFAULT_PERMISSION_POLICY;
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

import type {
  PermissionPolicy,
  PolicyVersion,
  RoleSpec,
} from '@platform/policy-shared/policy';
import type { MembershipRules } from './manage-membership-rules';
import {
  ACTION,
  type AppLimit,
  type AppPolicyKey,
  LIMIT,
  PERMISSION,
  ROLE,
} from './permission-catalog';

type Policy = PermissionPolicy<AppPolicyKey, AppLimit>;
type Version = PolicyVersion<AppPolicyKey, AppLimit>;
type Role = RoleSpec<AppPolicyKey, AppLimit>;

export function ruleOwnerKey(accountId: string | null): string {
  return accountId === null ? 'global' : `account/${accountId}`;
}

export type RuleRow = {
  readonly id: string;
  readonly owner_id?: string | null;
  readonly settings: unknown;
  readonly revision: number;
};

const DAILY = [
  ACTION.matchedGameStart,
  ACTION.onlineGameStart,
  ACTION.puzzlePlayStart,
  ACTION.puzzleRatedSolve,
  ACTION.puzzleHintUse,
] as const;

const SWITCHES = [
  PERMISSION.profileShowMembershipBadge,
  PERMISSION.profileApplyTheme,
  PERMISSION.spacesApplyTheme,
  PERMISSION.billingSubscribe,
] as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function savedRules(value: unknown) {
  if (typeof value !== 'string') return value;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed;
  } catch {
    return null;
  }
}

function earliest(a: number | null, b: number | null) {
  if (a === null) return b;
  return b === null ? a : Math.min(a, b);
}

function currentRules(row: RuleRow | undefined, nowMs: number) {
  const rules: MembershipRules = {};
  let next: number | null = null;
  const saved = savedRules(row?.settings);
  if (!record(saved)) return { rules, next };
  function read(rule: unknown) {
    if (!record(rule)) return undefined;
    const expiry = rule['expiresAtMs'];
    if (expiry !== undefined) {
      if (
        typeof expiry !== 'number' ||
        !Number.isSafeInteger(expiry) ||
        expiry <= nowMs
      )
        return undefined;
      next = earliest(next, expiry);
    }
    return rule['value'];
  }
  for (const key of SWITCHES) {
    const value = read(saved[key]);
    if (typeof value === 'boolean') rules[key] = { value };
  }
  for (const key of [LIMIT.hostedSpaces, ...DAILY] as const) {
    const value = read(saved[key]);
    if (
      value === null ||
      (typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 2147483647)
    )
      rules[key] = { value };
  }
  return { rules, next };
}

function adjustedPlan(role: Role, rules: MembershipRules, plan: string): Role {
  const grants = new Set(role.permissions);
  if (plan === ROLE.planFree) {
    for (const key of [
      PERMISSION.profileShowMembershipBadge,
      PERMISSION.profileApplyTheme,
    ] as const) {
      const rule = rules[key];
      if (rule?.value === true) grants.add(key);
      if (rule?.value === false) grants.delete(key);
    }
  }
  const quotas = { ...role.quotas };
  for (const key of DAILY) {
    const rule = rules[key];
    if (rule)
      quotas[key] = {
        limit: rule.value,
        window: 'day',
        resetBoundary: 'utcMidnight',
      };
  }
  const limits = { ...role.limits };
  const hosting = rules[LIMIT.hostedSpaces];
  if (hosting) limits[LIMIT.hostedSpaces] = hosting.value;
  return { ...role, permissions: [...grants], quotas, limits };
}

function applyVersion(
  base: Version,
  rules: MembershipRules,
  revision: string
): Version {
  const roles = { ...base.roles };
  for (const id of [ROLE.planFree, ROLE.planGuest]) {
    const role = base.roles[id];
    if (role) roles[id] = adjustedPlan(role, rules, id);
  }
  if (rules[PERMISSION.spacesApplyTheme]?.value) {
    roles[ROLE.membershipHost] = {
      when: { auth: 'verified', controlsSpace: true },
      permissions: [PERMISSION.spacesApplyTheme],
    };
  }
  const restrictions = { ...base.restrictions };
  if (rules[PERMISSION.billingSubscribe]?.value === false) {
    restrictions['salesPaused'] = {
      when: 'always',
      deny: [PERMISSION.billingSubscribe],
    };
  }
  return {
    ...base,
    roles,
    restrictions,
    version: `${base.version ?? '0'}/${revision}`,
  };
}

export function effectiveMembershipPolicy(
  policy: Policy,
  rows: readonly RuleRow[],
  accountId: string | null,
  nowMs: number
): { readonly policy: Policy; readonly next: number | null } {
  const shared = rows.find((row) => row.id === ruleOwnerKey(null));
  const own =
    accountId === null
      ? undefined
      : rows.find((row) => row.owner_id === accountId);
  if (!shared && !own) return { policy, next: null };
  const global = currentRules(shared, nowMs);
  const account = currentRules(own, nowMs);
  const rules = { ...global.rules, ...account.rules };
  const next = earliest(global.next, account.next);
  if (Object.keys(rules).length === 0) return { policy, next };
  const revision = `${shared?.revision ?? 0}.${own?.revision ?? 0}.${next ?? 0}`;
  const apply = (version: Version) => applyVersion(version, rules, revision);
  return {
    policy: {
      ...apply(policy),
      ...(policy.history ? { history: policy.history.map(apply) } : {}),
    },
    next,
  };
}

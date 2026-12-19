import { expect } from 'bun:test';
import { validatePermissionPolicy } from '@libs/permissions-shared-ts/parse-permission-policy';
import {
  ACTION,
  LIMIT,
  PERMISSION,
} from '@libs/permissions-shared-ts/permission-catalog';
import { PERMISSION_POLICY_VERSION } from '@libs/permissions-shared-ts/permission-policy';
import {
  decide,
  decideLimit,
  decideQuota,
  quotaWindowOf,
} from '@pkgs/permissions-shared-ts/decision';
import { policyAt } from '@pkgs/permissions-shared-ts/policy';
import { resolveSubject } from '@pkgs/permissions-shared-ts/resolve';

const DAY_MS = 86_400_000;

type PlanKind = 'guest' | 'free' | 'plus';
type ResolvedPolicy = ReturnType<typeof policyAt>;
type PlanSubject = ReturnType<typeof resolveSubject>;

function planFacts(plan: PlanKind) {
  return {
    auth: plan === 'guest' ? 'anonymous' : 'verified',
    membership: plan === 'plus' ? 'active' : 'none',
    subscription: plan === 'plus' ? 'live' : 'none',
  } as const;
}

function checkPlanQuotas(
  policy: ResolvedPolicy,
  subject: PlanSubject,
  plan: PlanKind,
  nowMs: number
): void {
  const startMs = Math.floor(nowMs / DAY_MS) * DAY_MS;
  const guest = plan === 'guest';
  for (const [action, cap] of [
    [ACTION.puzzleRatedSolve, 20],
    [ACTION.matchedGameStart, guest ? 10 : 15],
  ] as const) {
    const limited =
      guest || (plan === 'free' && action === ACTION.matchedGameStart);
    const label = plan + ' ' + action;
    expect(
      decideQuota(policy, subject, action, { used: cap - 1, nowMs }).allowed,
      label
    ).toBe(true);
    expect(
      decideQuota(policy, subject, action, { used: cap, nowMs }).allowed,
      label
    ).toBe(!limited);
    expect(
      quotaWindowOf(policy, subject, action, { nowMs, timeZone: 'Asia/Tokyo' }),
      label
    ).toEqual(limited ? { startMs, resetsAtMs: startMs + DAY_MS } : undefined);
  }
}

function checkPlanLimitsAndBilling(
  policy: ResolvedPolicy,
  subject: PlanSubject,
  plan: PlanKind,
  facts: ReturnType<typeof planFacts>
): void {
  expect(
    decideLimit(policy, subject, LIMIT.hostedSpaces, 0).allowed,
    plan
  ).toBe(true);
  expect(
    decideLimit(policy, subject, LIMIT.hostedSpaces, 1).allowed,
    plan
  ).toBe(plan === 'plus');
  expect(
    decideLimit(policy, subject, LIMIT.unfinishedMultiplayerGames, 0).allowed,
    plan
  ).toBe(true);
  expect(
    decideLimit(policy, subject, LIMIT.unfinishedMultiplayerGames, 1).allowed,
    plan
  ).toBe(false);
  expect(
    decide(policy, subject, PERMISSION.billingSubscribe).allowed,
    plan
  ).toBe(plan === 'free');
  expect(decide(policy, subject, PERMISSION.billingManage).allowed, plan).toBe(
    plan !== 'guest'
  );
  const off = resolveSubject(policy, { ...facts, billing: 'off' });
  for (const action of [
    PERMISSION.billingView,
    PERMISSION.billingSubscribe,
    PERMISSION.billingManage,
  ]) {
    expect(decide(policy, off, action).allowed, plan + ' ' + action).toBe(
      false
    );
  }
}

export function checkPlanPolicy(raw: unknown, nowMs: number): void {
  const parsed = validatePermissionPolicy(raw);
  if (!parsed.ok) throw new Error(parsed.issues.join(', '));
  const policy = policyAt(parsed.policy, nowMs);
  expect(policy.version).toBe(PERMISSION_POLICY_VERSION);
  for (const plan of ['guest', 'free', 'plus'] as const) {
    const facts = planFacts(plan);
    const subject = resolveSubject(policy, { ...facts, billing: 'on' });
    checkPlanQuotas(policy, subject, plan, nowMs);
    checkPlanLimitsAndBilling(policy, subject, plan, facts);
  }
}

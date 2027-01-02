import { expect } from 'bun:test';
import {
  decide,
  decideLimit,
  decideQuota,
  quotaWindowOf,
} from '@platform/policy-shared/decision';
import { policyAt } from '@platform/policy-shared/policy';
import { resolveSubject } from '@platform/policy-shared/resolve';
import { validatePermissionPolicy } from '@product/permissions-shared/parse-permission-policy';
import {
  ACTION,
  LIMIT,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { PERMISSION_POLICY_VERSION } from '@product/permissions-shared/permission-policy';

function checkSyntheticBillingPermission(
  policy: ReturnType<typeof policyAt>
): void {
  const synthetic = resolveSubject(policy, {
    auth: 'verified',
    synthetic: true,
    entitlement: 'none',
    subscription: 'none',
    billing: 'on',
  });
  expect(
    decide(policy, synthetic, PERMISSION.billingUseTestProvider).allowed,
    'synthetic verified account with billing on'
  ).toBe(true);
  const syntheticOff = resolveSubject(policy, {
    auth: 'verified',
    synthetic: true,
    entitlement: 'none',
    subscription: 'none',
    billing: 'off',
  });
  expect(
    decide(policy, syntheticOff, PERMISSION.billingUseTestProvider).allowed,
    'synthetic verified account with billing off'
  ).toBe(false);
}

export function checkPlanPolicy(raw: unknown, nowMs: number): void {
  const parsed = validatePermissionPolicy(raw);
  if (!parsed.ok) throw new Error(parsed.issues.join(', '));
  const policy = policyAt(parsed.policy, nowMs);
  expect(policy.version).toBe(PERMISSION_POLICY_VERSION);

  for (const plan of ['guest', 'free', 'paid'] as const) {
    const guest = plan === 'guest';
    const facts = {
      auth: guest ? 'anonymous' : 'verified',
      entitlement: plan === 'paid' ? 'active' : 'none',
      subscription: plan === 'paid' ? 'live' : 'none',
    };
    const subject = resolveSubject(policy, { ...facts, billing: 'on' });
    checkFreePlay(policy, subject, plan, nowMs);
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
    expect(
      decide(policy, subject, PERMISSION.billingManage).allowed,
      plan
    ).toBe(!guest);
    expect(
      decide(policy, subject, PERMISSION.billingUseTestProvider).allowed,
      plan
    ).toBe(false);
    const off = resolveSubject(policy, { ...facts, billing: 'off' });
    for (const action of [
      PERMISSION.billingView,
      PERMISSION.billingSubscribe,
      PERMISSION.billingManage,
      PERMISSION.billingUseTestProvider,
    ]) {
      expect(decide(policy, off, action).allowed, plan + ' ' + action).toBe(
        false
      );
    }
  }
  checkSyntheticBillingPermission(policy);
}

function checkFreePlay(
  policy: ReturnType<typeof policyAt>,
  subject: ReturnType<typeof resolveSubject>,
  plan: string,
  nowMs: number
) {
  const hosting = decideLimit(policy, subject, LIMIT.hostedSpaces, 1);
  expect(hosting.allowed, plan).toBe(true);
  expect(hosting.limit, plan).toBeUndefined();
  for (const action of [
    ACTION.puzzleRatedSolve,
    ACTION.puzzlePlayStart,
    ACTION.puzzleHintUse,
    ACTION.onlineGameStart,
    ACTION.matchedGameStart,
  ]) {
    const label = plan + ' ' + action;
    expect(
      decideQuota(policy, subject, action, { used: 20, nowMs }).allowed,
      label
    ).toBe(true);
    expect(
      quotaWindowOf(policy, subject, action, { nowMs }),
      label
    ).toBeUndefined();
  }
}

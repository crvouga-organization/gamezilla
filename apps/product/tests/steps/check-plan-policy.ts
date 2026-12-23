import { expect } from 'bun:test';
import { validatePermissionPolicy } from '@product/permissions-shared/parse-permission-policy';
import {
  ACTION,
  LIMIT,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { PERMISSION_POLICY_VERSION } from '@product/permissions-shared/permission-policy';
import {
  decide,
  decideLimit,
  decideQuota,
  quotaWindowOf,
} from '@platform/permissions-shared/decision';
import { policyAt } from '@platform/permissions-shared/policy';
import { resolveSubject } from '@platform/permissions-shared/resolve';

const DAY_MS = 86_400_000;

export function checkPlanPolicy(raw: unknown, nowMs: number): void {
  const parsed = validatePermissionPolicy(raw);
  if (!parsed.ok) throw new Error(parsed.issues.join(', '));
  const policy = policyAt(parsed.policy, nowMs);
  expect(policy.version).toBe(PERMISSION_POLICY_VERSION);

  for (const plan of ['guest', 'free', 'plus'] as const) {
    const guest = plan === 'guest';
    const facts = {
      auth: guest ? 'anonymous' : 'verified',
      membership: plan === 'plus' ? 'active' : 'none',
      subscription: plan === 'plus' ? 'live' : 'none',
    };
    const subject = resolveSubject(policy, { ...facts, billing: 'on' });
    checkDaily(policy, subject, plan, nowMs);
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
    expect(
      decide(policy, subject, PERMISSION.billingManage).allowed,
      plan
    ).toBe(!guest);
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
}

function checkDaily(
  policy: ReturnType<typeof policyAt>,
  subject: ReturnType<typeof resolveSubject>,
  plan: string,
  nowMs: number
) {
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
      quotaWindowOf(policy, subject, action, {
        nowMs,
        timeZone: 'Asia/Tokyo',
      }),
      label
    ).toEqual(limited ? { startMs, resetsAtMs: startMs + DAY_MS } : undefined);
  }
}

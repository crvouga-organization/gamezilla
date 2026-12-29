import { describe, expect, test } from 'bun:test';
import { policyAt } from '@platform/policy-shared/policy';
import { resolveSubject } from '@platform/policy-shared/resolve';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  decideMatchedGameAllowance,
  matchedGamesLeftShown,
} from '@product/permissions-shared/matched-game-allowance';
import {
  buildPermissionPolicy,
  DEFAULT_PERMISSION_POLICY,
  MATCHED_GAMES_LEFT_SHOWN_AT,
} from '@product/permissions-shared/permission-policy';
import fc from 'fast-check';

const DAY_MS = 86_400_000;
const NOW = Date.parse('2026-09-19T12:00:00.000Z');
const MIDNIGHT = Math.floor(NOW / DAY_MS) * DAY_MS;
const GUEST_MATCHED_GAMES_PER_DAY = 10;
const POLICY = policyAt(
  buildPermissionPolicy({
    usageLimits: {
      matchedGames: {
        guest: GUEST_MATCHED_GAMES_PER_DAY,
        free: 15,
        paid: null,
      },
    },
  }),
  NOW
);
const GUEST = resolveSubject(POLICY, { auth: 'anonymous', membership: 'none' });
const ACCOUNT = resolveSubject(POLICY, {
  auth: 'verified',
  membership: 'active',
});

function begun(today: number, earlier: number): readonly string[] {
  return [
    ...Array.from({ length: today }, () => new Date(MIDNIGHT).toISOString()),
    ...Array.from({ length: earlier }, () =>
      new Date(MIDNIGHT - 1).toISOString()
    ),
  ];
}

const counts = fc.record({
  today: fc.integer({ min: 0, max: GUEST_MATCHED_GAMES_PER_DAY + 3 }),
  earlier: fc.integer({ min: 0, max: 30 }),
});

describe('matched games left today', () => {
  test('the default policy never shows a counter or blocks a new match', () => {
    for (const subject of [
      GUEST,
      ACCOUNT,
      resolveSubject(DEFAULT_PERMISSION_POLICY, {
        auth: 'verified',
        membership: 'none',
      }),
    ]) {
      const usage = { startedAt: begun(100, 7), nowMs: NOW };
      expect(
        matchedGamesLeftShown(DEFAULT_PERMISSION_POLICY, subject, usage)
      ).toBeNull();
      expect(
        decideMatchedGameAllowance(DEFAULT_PERMISSION_POLICY, subject, usage)
          .allowed
      ).toBe(true);
    }
  });

  test('a guest is told what is left only when 1 to 3 matched games are', () => {
    assertProperty(
      'a guest is told what is left only when 1 to 3 matched games are',
      fc.property(counts, ({ today, earlier }) => {
        const left = Math.max(0, GUEST_MATCHED_GAMES_PER_DAY - today);
        const shown = matchedGamesLeftShown(POLICY, GUEST, {
          startedAt: begun(today, earlier),
          nowMs: NOW,
        });
        const told = left >= 1 && left <= MATCHED_GAMES_LEFT_SHOWN_AT;
        expect(shown?.left ?? null).toBe(told ? left : null);
        if (shown !== null)
          expect(shown.unlock).toMatchObject({
            allowed: false,
            reason: 'quota_exhausted',
          });
      })
    );
  });

  test('a Plus member is never told how many matched games are left', () => {
    assertProperty(
      'a Plus member is never told how many matched games are left',
      fc.property(counts, ({ today, earlier }) => {
        expect(
          matchedGamesLeftShown(POLICY, ACCOUNT, {
            startedAt: begun(today, earlier),
            nowMs: NOW,
          })
        ).toBeNull();
      })
    );
  });
});

test('a valid account credit extends a configured daily allowance by three games', () => {
  const free = resolveSubject(POLICY, { auth: 'verified', membership: 'none' });
  const rewards = [
    { amount: 3, consumed_at: MIDNIGHT },
    { amount: 3, consumed_at: MIDNIGHT - 1 },
  ];
  for (const today of [14, 15, 16, 17, 18, 19]) {
    const at = { startedAt: begun(today, 7), nowMs: NOW, rewards };
    expect(decideMatchedGameAllowance(POLICY, free, at).allowed).toBe(
      today < 18
    );
    expect(decideMatchedGameAllowance(POLICY, GUEST, at).allowed).toBe(false);
    expect(decideMatchedGameAllowance(POLICY, ACCOUNT, at).allowed).toBe(true);
    expect(matchedGamesLeftShown(POLICY, free, at)?.left ?? 0).toBe(
      today >= 15 && today < 18 ? 18 - today : 0
    );
  }
});

test('earned bonus games extend limit and remaining without clamping when earlier games were aborted', () => {
  const free = resolveSubject(POLICY, { auth: 'verified', membership: 'none' });
  const rewards = [{ amount: 3, consumed_at: MIDNIGHT }];
  const withOneUsed = decideMatchedGameAllowance(POLICY, free, {
    startedAt: begun(1, 0),
    nowMs: NOW,
    rewards,
    amount: 0,
  });
  expect(withOneUsed).toMatchObject({
    allowed: true,
    limit: 18,
    remaining: 17,
  });
  const startingNext = decideMatchedGameAllowance(POLICY, free, {
    startedAt: begun(1, 0),
    nowMs: NOW,
    rewards,
    amount: 1,
  });
  expect(startingNext).toMatchObject({
    allowed: true,
    limit: 18,
    remaining: 16,
  });
  const exhausted = decideMatchedGameAllowance(POLICY, free, {
    startedAt: begun(18, 0),
    nowMs: NOW,
    rewards,
    amount: 1,
  });
  expect(exhausted).toMatchObject({
    allowed: false,
    reason: 'quota_exhausted',
    limit: 18,
    remaining: 0,
  });
});

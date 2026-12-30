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
        account: 15,
      },
    },
  }),
  NOW
);
const GUEST = resolveSubject(POLICY, {
  auth: 'anonymous',
  entitlement: 'none',
});
const FREE = resolveSubject(POLICY, { auth: 'verified', entitlement: 'none' });
const MEMBER = resolveSubject(POLICY, {
  auth: 'verified',
  entitlement: 'active',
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
  today: fc.integer({ min: 0, max: 20 }),
  earlier: fc.integer({ min: 0, max: 30 }),
});

describe('matched games left today', () => {
  test('the default policy never shows a counter or blocks a new match', () => {
    for (const subject of [GUEST, FREE, MEMBER]) {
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

  test('entitlement never changes the daily counter or permission to start a match', () => {
    assertProperty(
      'entitlement never changes the daily counter or permission to start a match',
      fc.property(counts, ({ today, earlier }) => {
        const usage = { startedAt: begun(today, earlier), nowMs: NOW };
        expect(matchedGamesLeftShown(POLICY, MEMBER, usage)).toEqual(
          matchedGamesLeftShown(POLICY, FREE, usage)
        );
        expect(decideMatchedGameAllowance(POLICY, MEMBER, usage)).toEqual(
          decideMatchedGameAllowance(POLICY, FREE, usage)
        );
      })
    );
  });
});

test('only starts in the current day count toward the configured account allowance', () => {
  for (const today of [0, 11, 12, 13, 14, 15, 16, 18]) {
    const at = { startedAt: begun(today, 20), nowMs: NOW };
    const decision = decideMatchedGameAllowance(POLICY, FREE, at);
    expect(decision.allowed).toBe(today < 15);
    expect(decision.limit).toBe(15);
    expect(decision.remaining).toBe(Math.max(0, 14 - today));
    expect(matchedGamesLeftShown(POLICY, FREE, at)?.left ?? 0).toBe(
      today >= 12 && today < 15 ? 15 - today : 0
    );
  }
});

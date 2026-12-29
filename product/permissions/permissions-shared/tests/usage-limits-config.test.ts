import { describe, expect, test } from 'bun:test';
import {
  decideLimit,
  decideQuota,
  resolveUnlockRef,
} from '@platform/policy-shared/decision';
import { createSubject } from '@platform/policy-shared/subject';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { accessFactsChangeAtMs } from '@product/permissions-shared/access-facts';
import { evaluateQuota } from '@product/permissions-shared/evaluate-quota';
import { parsePermissionPolicy } from '@product/permissions-shared/parse-permission-policy';
import {
  ACTION,
  LIMIT,
  ROLE,
} from '@product/permissions-shared/permission-catalog';
import {
  buildPermissionPolicy,
  DEFAULT_PERMISSION_POLICY,
  DEFAULT_USAGE_LIMITS,
  permissionPolicyForAdmins,
} from '@product/permissions-shared/permission-policy';

const NOON = Date.UTC(2026, 11, 21, 12);
const GUEST = createSubject([ROLE.baseline, ROLE.planGuest]);
const FREE = createSubject([ROLE.baseline, ROLE.planFree]);
const PAID = createSubject([ROLE.baseline, ROLE.planPaid]);

const CUSTOM_POLICY = buildPermissionPolicy({
  adminAccountIds: ['admin-b', 'admin-a', 'admin-b'],
  usageLimits: {
    puzzleHints: { guest: 2, free: 8, paid: 40 },
    puzzlesPlayed: { guest: 12, free: 30, paid: null },
    onlineGames: { guest: 4, free: 14, paid: null },
    matchedGames: { guest: 3, free: 9, paid: 50 },
    ratedPuzzles: { guest: 6, free: 25, paid: null },
    hostedSpaces: { guest: 0, free: 3, paid: 10 },
    bugReports: { guest: 5, free: 25, paid: 75 },
  },
});

test('DEFAULT_USAGE_LIMITS matches the shipped defaults', () => {
  expect(DEFAULT_USAGE_LIMITS).toEqual({
    matchedGames: { guest: null, free: null, paid: null },
    onlineGames: { guest: null, free: null, paid: null },
    puzzlesPlayed: { guest: null, free: null, paid: null },
    ratedPuzzles: { guest: null, free: null, paid: null },
    puzzleHints: { guest: null, free: null, paid: null },
    hostedSpaces: { guest: null, free: null, paid: null },
    bugReports: { guest: 20, free: 100, paid: 100 },
  });
});

describe('default usage limits and unlock refs', () => {
  test('all plans can keep playing and hosting without a reset or an upgrade', () => {
    for (const subject of [GUEST, FREE, PAID]) {
      for (const action of [
        ACTION.matchedGameStart,
        ACTION.onlineGameStart,
        ACTION.puzzlePlayStart,
        ACTION.puzzleRatedSolve,
        ACTION.puzzleHintUse,
      ]) {
        expect(
          decideQuota(DEFAULT_PERMISSION_POLICY, subject, action, {
            used: 1_000_000,
            nowMs: NOON,
          })
        ).toEqual({
          allowed: true,
          policyVersion: DEFAULT_PERMISSION_POLICY.version ?? '0',
        });
      }
      expect(
        decideLimit(
          DEFAULT_PERMISSION_POLICY,
          subject,
          LIMIT.hostedSpaces,
          1_000_000
        )
      ).toEqual({
        allowed: true,
        policyVersion: DEFAULT_PERMISSION_POLICY.version ?? '0',
      });
      expect(
        decideLimit(
          DEFAULT_PERMISSION_POLICY,
          subject,
          LIMIT.unfinishedMultiplayerGames,
          1
        ).allowed
      ).toBe(false);
      expect(
        decideQuota(
          DEFAULT_PERMISSION_POLICY,
          subject,
          ACTION.bugReportSubmit,
          { used: 100, nowMs: NOON }
        ).allowed
      ).toBe(false);
    }
  });
});

describe('usage guidance', () => {
  test('configured quotas point to usage and the reset when exhausted', () => {
    for (const [action, prefix] of [
      [ACTION.matchedGameStart, 'unlock.matched.keep-playing'],
      [ACTION.puzzleRatedSolve, 'unlock.rated.limit'],
      [ACTION.puzzleHintUse, 'unlock.hint.limit'],
      [ACTION.puzzlePlayStart, 'unlock.puzzle-play.limit'],
      [ACTION.onlineGameStart, 'unlock.online-game.limit'],
    ] as const) {
      const denied = decideQuota(CUSTOM_POLICY, GUEST, action, {
        used: 100,
        nowMs: NOON,
      });
      expect(denied.allowed).toBe(false);
      expect(denied.reason).toBe('quota_exhausted');
      expect(resolveUnlockRef(CUSTOM_POLICY, denied.unlockRef ?? '')).toEqual({
        titleKey: `${prefix}.title`,
        bodyKey: `${prefix}.body`,
        ctaTarget: 'usage',
        secondaryCta: 'wait_for_reset',
      });
    }
  });
});

describe('buildPermissionPolicy usage limit overrides', () => {
  test('overrides hints, puzzles played, online games, matched games, rated puzzles, and bug reports', () => {
    const cases = [
      [GUEST, ACTION.puzzleHintUse, 2, false, 2],
      [FREE, ACTION.puzzleHintUse, 7, true, 8],
      [PAID, ACTION.puzzleHintUse, 40, false, 40],
      [GUEST, ACTION.puzzlePlayStart, 12, false, 12],
      [FREE, ACTION.puzzlePlayStart, 30, false, 30],
      [GUEST, ACTION.onlineGameStart, 4, false, 4],
      [FREE, ACTION.onlineGameStart, 14, false, 14],
      [GUEST, ACTION.matchedGameStart, 3, false, 3],
      [FREE, ACTION.matchedGameStart, 9, false, 9],
      [PAID, ACTION.matchedGameStart, 50, false, 50],
      [GUEST, ACTION.puzzleRatedSolve, 6, false, 6],
      [FREE, ACTION.puzzleRatedSolve, 25, false, 25],
      [GUEST, ACTION.bugReportSubmit, 5, false, 5],
      [FREE, ACTION.bugReportSubmit, 25, false, 25],
      [PAID, ACTION.bugReportSubmit, 75, false, 75],
    ] as const;

    for (const [subject, action, used, allowed, limit] of cases) {
      expect(
        decideQuota(CUSTOM_POLICY, subject, action, { used, nowMs: NOON })
      ).toMatchObject({ allowed, limit, remaining: 0 });
    }
  });

  test('overrides hostedSpaces limits and deduplicates adminAccountIds', () => {
    expect(
      decideLimit(CUSTOM_POLICY, GUEST, LIMIT.hostedSpaces, 0)
    ).toMatchObject({
      allowed: false,
      limit: 0,
      remaining: 0,
    });
    expect(
      decideLimit(CUSTOM_POLICY, FREE, LIMIT.hostedSpaces, 2)
    ).toMatchObject({
      allowed: true,
      limit: 3,
      remaining: 0,
    });
    expect(
      decideLimit(CUSTOM_POLICY, PAID, LIMIT.hostedSpaces, 10)
    ).toMatchObject({
      allowed: false,
      limit: 10,
      remaining: 0,
    });
    expect(CUSTOM_POLICY.roles[ROLE.admin]?.when).toEqual({
      auth: 'verified',
      accountId: ['admin-a', 'admin-b'],
    });
  });
});

describe('permissionPolicyForAdmins usage limit overrides', () => {
  test('forwards optional usage limit overrides', () => {
    const policy = permissionPolicyForAdmins(['admin-1'], {
      puzzleHints: { guest: 1, free: 4, paid: null },
    });
    expect(
      decideQuota(policy, GUEST, ACTION.puzzleHintUse, { used: 1, nowMs: NOON })
    ).toMatchObject({ allowed: false, limit: 1, remaining: 0 });
    expect(policy.roles[ROLE.admin]?.when).toEqual({
      auth: 'verified',
      accountId: ['admin-1'],
    });
  });
});

test('accessFactsChangeAtMs and parsePermissionPolicy handle lapse and malformed JSON', () => {
  const nowMs = Date.parse('2026-09-19T12:00:00.000Z');
  const periodEndMs = Date.parse('2026-10-01T00:00:00.000Z');
  expect(
    accessFactsChangeAtMs({
      signedIn: false,
      subscription: null,
      billingEnabled: true,
      nowMs,
      graceMs: 0,
      confirmedAtMs: nowMs,
    })
  ).toBeNull();
  expect(
    accessFactsChangeAtMs({
      signedIn: true,
      subscription: {
        status: 'ended',
        currentPeriodEndMs: periodEndMs,
        cancelAtPeriodEnd: true,
        verifiedAtMs: nowMs,
      },
      billingEnabled: true,
      nowMs,
      graceMs: 0,
      confirmedAtMs: nowMs,
    })
  ).toBe(nowMs + 1);
  expect(parsePermissionPolicy('{not-json')).toEqual(DEFAULT_PERMISSION_POLICY);
});

test('evaluateQuota re-queries ledger when quota window starts before today', async () => {
  const guestRole = DEFAULT_PERMISSION_POLICY.roles[ROLE.planGuest];
  if (guestRole === undefined) throw new Error('missing planGuest');
  const weeklyPolicy = {
    ...DEFAULT_PERMISSION_POLICY,
    roles: {
      ...DEFAULT_PERMISSION_POLICY.roles,
      [ROLE.planGuest]: {
        ...guestRole,
        quotas: {
          ...guestRole.quotas,
          [ACTION.puzzleHintUse]: { limit: 10, window: 'week' as const },
        },
      },
    },
  };
  const nowMs = Date.parse('2026-09-19T12:00:00.000Z');
  let ledgerQueries = 0;
  const db = {
    query: async (q: { readonly sql: string }) => {
      if (q.sql.includes('client_config')) {
        return [
          {
            id: ClientConfigKey.permissionPolicy,
            value: JSON.stringify(weeklyPolicy),
            deleted_at: null,
          },
        ];
      }
      ledgerQueries += 1;
      return [];
    },
  };
  const decision = await evaluateQuota(db, {
    identity: { actorId: 'anon-week', accountId: null, isAnon: true },
    quota: ACTION.puzzleHintUse,
    nowMs,
    clientAtMs: nowMs,
    amount: 1,
  });
  expect(decision.allowed).toBe(true);
  expect(ledgerQueries).toBe(2);
});

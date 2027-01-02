import { describe, expect, test } from 'bun:test';
import { decide } from '@platform/policy-shared/decision';
import type { Facts } from '@platform/policy-shared/facts';
import {
  limitsOf,
  permissionsOf,
  quotasOf,
  resolveSubject,
} from '@platform/policy-shared/resolve';
import {
  ACTION,
  isQuotaAction,
  LIMIT,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';

const IDENTITIES: Readonly<Record<'guest' | 'account' | 'entitled', Facts>> = {
  guest: { auth: 'anonymous', entitlement: 'none' },
  account: { auth: 'verified', entitlement: 'none' },
  entitled: { auth: 'verified', entitlement: 'active', subscription: 'live' },
};

const ENTITLEMENT_IN_GRACE: Facts = {
  auth: 'verified',
  entitlement: 'active',
  subscription: 'none',
};

function cell(identity: keyof typeof IDENTITIES, key: string): string {
  const subject = resolveSubject(
    DEFAULT_PERMISSION_POLICY,
    IDENTITIES[identity]
  );
  if (isQuotaAction(key)) {
    const grant = quotasOf(DEFAULT_PERMISSION_POLICY, subject).get(key);
    if (grant === undefined) return 'deny';
    return grant.limit === null
      ? `unlimited/${grant.window}`
      : `${String(grant.limit)}/${grant.window}`;
  }
  return permissionsOf(DEFAULT_PERMISSION_POLICY, subject).has(key)
    ? 'allow'
    : 'deny';
}

function limitCell(identity: keyof typeof IDENTITIES, key: string): string {
  const subject = resolveSubject(
    DEFAULT_PERMISSION_POLICY,
    IDENTITIES[identity]
  );
  const cap = limitsOf(DEFAULT_PERMISSION_POLICY, subject).get(key);
  if (cap === undefined) return 'unset';
  return cap === null ? 'unlimited' : String(cap);
}

const EXPECTED: ReadonlyArray<readonly [string, string, string, string]> = [
  [PERMISSION.adminAccess, 'deny', 'deny', 'deny'],
  [PERMISSION.friendsUse, 'deny', 'allow', 'allow'],
  [PERMISSION.peopleSearch, 'deny', 'allow', 'allow'],
  [PERMISSION.notificationsReceive, 'deny', 'allow', 'allow'],
  [PERMISSION.profileDeleteAccount, 'deny', 'allow', 'allow'],
  [PERMISSION.profileExportData, 'deny', 'allow', 'allow'],
  [PERMISSION.profileEdit, 'allow', 'allow', 'allow'],
  [PERMISSION.profileShowBadge, 'deny', 'deny', 'allow'],
  [PERMISSION.profileCustomizePet, 'deny', 'deny', 'allow'],
  [PERMISSION.profileReact, 'deny', 'allow', 'allow'],
  [PERMISSION.profileView, 'deny', 'deny', 'deny'],
  [PERMISSION.profileViewActivity, 'deny', 'deny', 'deny'],
  [PERMISSION.profileViewFriends, 'deny', 'deny', 'deny'],
  [PERMISSION.profileViewMatches, 'deny', 'deny', 'deny'],
  [PERMISSION.profileViewStats, 'deny', 'deny', 'deny'],
  [PERMISSION.profileViewPresence, 'deny', 'deny', 'deny'],
  [PERMISSION.friendsSendRequest, 'deny', 'deny', 'deny'],
  [PERMISSION.friendsCancelRequest, 'deny', 'deny', 'deny'],
  [PERMISSION.friendsAnswerRequest, 'deny', 'deny', 'deny'],
  [PERMISSION.billingView, 'allow', 'allow', 'allow'],
  [PERMISSION.billingSubscribe, 'deny', 'allow', 'allow'],
  [PERMISSION.billingManage, 'deny', 'allow', 'allow'],
  [PERMISSION.billingUseTestProvider, 'deny', 'deny', 'deny'],
  [PERMISSION.matchmakingUse, 'allow', 'allow', 'allow'],
  [PERMISSION.matchmakingView, 'allow', 'allow', 'allow'],
  [PERMISSION.matchmakingStop, 'allow', 'allow', 'allow'],
  [PERMISSION.matchmakingChangeRange, 'allow', 'allow', 'allow'],
  [PERMISSION.gameMultiplayerWatch, 'deny', 'deny', 'deny'],
  [PERMISSION.gameMultiplayerPlay, 'allow', 'allow', 'allow'],
  [PERMISSION.gameMultiplayerResign, 'allow', 'allow', 'allow'],
  [PERMISSION.gameMultiplayerControl, 'deny', 'deny', 'deny'],
  [PERMISSION.matchmakingSeekForSpace, 'deny', 'deny', 'deny'],
  [PERMISSION.puzzlesPlay, 'allow', 'allow', 'allow'],
  [PERMISSION.puzzlesCustomizeFeed, 'deny', 'allow', 'allow'],
  [PERMISSION.puzzlesManage, 'deny', 'deny', 'deny'],
  [PERMISSION.puzzlesCreateContent, 'allow', 'allow', 'allow'],
  [PERMISSION.puzzlesReadOwnContent, 'allow', 'allow', 'allow'],
  [PERMISSION.puzzlesEditContent, 'deny', 'deny', 'deny'],
  [PERMISSION.puzzlesEditAttempt, 'deny', 'deny', 'deny'],
  [PERMISSION.puzzlesPublishContent, 'deny', 'deny', 'deny'],
  [PERMISSION.puzzlesPlaytestContent, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesStart, 'allow', 'allow', 'allow'],
  [PERMISSION.spacesCreate, 'allow', 'allow', 'allow'],
  [PERMISSION.spacesJoin, 'allow', 'allow', 'allow'],
  [PERMISSION.spacesLeave, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesParticipate, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesRename, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesStop, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesEnd, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesManageMembers, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesSelectGame, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesShowScreen, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesLeadPuzzle, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesLeadClassroom, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesRunRoom, 'deny', 'deny', 'deny'],
  [PERMISSION.spacesInviteUser, 'deny', 'deny', 'deny'],
  [PERMISSION.observatoryView, 'deny', 'deny', 'deny'],
  [PERMISSION.observatoryWatch, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionCreate, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionConfigure, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionInvite, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionBot, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionStart, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionCancel, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionJoin, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionPlay, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionWatch, 'deny', 'deny', 'deny'],
  [PERMISSION.gameSessionRunLocal, 'deny', 'deny', 'deny'],
  [ACTION.puzzleRatedSolve, 'unlimited/day', 'unlimited/day', 'unlimited/day'],
  [ACTION.puzzleHintUse, 'unlimited/day', 'unlimited/day', 'unlimited/day'],
  [ACTION.puzzlePlayStart, 'unlimited/day', 'unlimited/day', 'unlimited/day'],
  [ACTION.onlineGameStart, 'unlimited/day', 'unlimited/day', 'unlimited/day'],
  [ACTION.matchedGameStart, 'unlimited/day', 'unlimited/day', 'unlimited/day'],
  [ACTION.bugReportSubmit, '20/day', '100/day', '100/day'],
];

describe('shipped policy matrix', () => {
  test('lists every catalogued permission and action exactly once', () => {
    const listed = EXPECTED.map(([key]) => key).sort();
    const catalogued = [
      ...Object.values(PERMISSION),
      ...Object.values(ACTION),
    ].sort();
    expect(listed).toEqual(catalogued);
  });

  test('every identity × key resolves as pinned', () => {
    const actual = EXPECTED.map(([key]) => [
      key,
      cell('guest', key),
      cell('account', key),
      cell('entitled', key),
    ]);
    expect(actual).toEqual(EXPECTED.map((row) => [...row]));
  });
});

describe('shipped policy matrix', () => {
  test('every identity × limit resolves as pinned', () => {
    expect(Object.values(LIMIT)).toEqual([
      LIMIT.hostedSpaces,
      LIMIT.unfinishedMultiplayerGames,
    ]);
    expect(
      (['guest', 'account', 'entitled'] as const).map((identity) =>
        limitCell(identity, LIMIT.unfinishedMultiplayerGames)
      )
    ).toEqual(['1', '1', '1']);
    expect([
      limitCell('guest', LIMIT.hostedSpaces),
      limitCell('account', LIMIT.hostedSpaces),
      limitCell('entitled', LIMIT.hostedSpaces),
    ]).toEqual(['unlimited', 'unlimited', 'unlimited']);
  });

  test('each fact combination resolves to exactly one identity role', () => {
    for (const auth of ['anonymous', 'verified', undefined]) {
      for (const entitlement of ['none', 'active', undefined]) {
        const facts: Facts = {
          ...(auth === undefined ? {} : { auth }),
          ...(entitlement === undefined ? {} : { entitlement }),
        };
        const identities = resolveSubject(
          DEFAULT_PERMISSION_POLICY,
          facts
        ).roles.filter((role) => role.startsWith('identity:'));
        expect({ facts, n: identities.length }).toEqual({
          facts,
          n:
            auth === 'anonymous' ||
            (auth === 'verified' && entitlement !== undefined)
              ? 1
              : 0,
        });
      }
    }
  });
});

describe('shipped policy matrix', () => {
  test('restrictions: what each caller is told, with billing on and off', () => {
    const reason = (facts: Facts, key: string): string => {
      const decision = decide(
        DEFAULT_PERMISSION_POLICY,
        resolveSubject(DEFAULT_PERMISSION_POLICY, facts),
        key
      );
      return decision.allowed ? 'allow' : (decision.reason ?? 'not_granted');
    };
    const row = (key: string) => [
      key,
      reason({ ...IDENTITIES.guest, billing: 'on' }, key),
      reason({ ...IDENTITIES.account, billing: 'on' }, key),
      reason({ ...IDENTITIES.entitled, billing: 'on' }, key),
      reason({ ...ENTITLEMENT_IN_GRACE, billing: 'on' }, key),
      reason({ ...IDENTITIES.account, billing: 'off' }, key),
    ];
    const A = 'allow';
    const ACCOUNT = 'requires_account';
    const OFF = 'not_granted';
    expect([
      row(PERMISSION.friendsUse),
      row(PERMISSION.peopleSearch),
      row(PERMISSION.notificationsReceive),
      row(PERMISSION.matchmakingUse),
      row(PERMISSION.puzzlesCustomizeFeed),
      row(PERMISSION.billingView),
      row(PERMISSION.billingSubscribe),
      row(PERMISSION.billingManage),
      row(PERMISSION.puzzlesPlay),
    ]).toEqual([
      [PERMISSION.friendsUse, ACCOUNT, A, A, A, A],
      [PERMISSION.peopleSearch, ACCOUNT, A, A, A, A],
      [PERMISSION.notificationsReceive, ACCOUNT, A, A, A, A],
      [PERMISSION.matchmakingUse, A, A, A, A, A],
      [PERMISSION.puzzlesCustomizeFeed, ACCOUNT, A, A, A, A],
      [PERMISSION.billingView, A, A, A, A, OFF],
      [PERMISSION.billingSubscribe, ACCOUNT, A, OFF, A, OFF],
      [PERMISSION.billingManage, ACCOUNT, A, A, A, OFF],
      [PERMISSION.puzzlesPlay, A, A, A, A, A],
    ]);
  });
});

describe('shipped policy matrix', () => {
  test('every requires_account denial has an unlock to follow', () => {
    for (const key of Object.values(PERMISSION)) {
      const decision = decide(
        DEFAULT_PERMISSION_POLICY,
        resolveSubject(DEFAULT_PERMISSION_POLICY, IDENTITIES.guest),
        key
      );
      if (decision.reason !== 'requires_account') continue;
      expect({ key, unlockRef: decision.unlockRef }).toEqual({
        key,
        unlockRef: `${key}#requires_account`,
      });
    }
  });

  test('only verified synthetic accounts with billing enabled may use the test billing provider', () => {
    const allowed = (facts: Facts): boolean =>
      decide(
        DEFAULT_PERMISSION_POLICY,
        resolveSubject(DEFAULT_PERMISSION_POLICY, facts),
        PERMISSION.billingUseTestProvider
      ).allowed;
    expect(allowed({ auth: 'verified', synthetic: true, billing: 'on' })).toBe(
      true
    );
    expect(allowed({ auth: 'verified', synthetic: true, billing: 'off' })).toBe(
      false
    );
    expect(allowed({ auth: 'anonymous', synthetic: true, billing: 'on' })).toBe(
      false
    );
    expect(allowed({ auth: 'verified', synthetic: false, billing: 'on' })).toBe(
      false
    );
    expect(allowed({ auth: 'verified', billing: 'on' })).toBe(false);
  });
});

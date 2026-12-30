import type { DecisionLayer } from '@platform/dmn-shared/registry';
import {
  decide,
  decideLimit,
  decideQuota,
  quotaWindowOf,
} from '@platform/policy-shared/decision';
import type { PolicyVersion } from '@platform/policy-shared/policy';
import { policyAt } from '@platform/policy-shared/policy';
import { resolveSubject } from '@platform/policy-shared/resolve';
import type { Subject } from '@platform/policy-shared/subject';
import type { AccessScope } from '@product/permissions-shared/access-scope';
import { grantKeyOf } from '@product/permissions-shared/capabilities';
import { decideGrant } from '@product/permissions-shared/decide-for-actor';
import { unitsSince } from '@product/permissions-shared/ledger-time';
import { decideMatchedGameAllowance } from '@product/permissions-shared/matched-game-allowance';
import type { CaseInput } from '@product/permissions-shared/people';
import {
  CASE_NOW_MS,
  capabilityOf,
  countInput,
  DMN_INPUT,
  factsOf,
  identityFor,
  personOf,
  spacePresenceOf,
} from '@product/permissions-shared/people';
import type {
  AppGrantKey,
  AppLimit,
  AppPolicyKey,
  AppQuota,
} from '@product/permissions-shared/permission-catalog';
import {
  ACTION,
  LIMIT,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import {
  DEFAULT_PERMISSION_POLICY,
  permissionPolicyForAdmins,
} from '@product/permissions-shared/permission-policy';
import { startedEntries } from '@product/permissions-shared/puzzle-ledger';
import {
  ACCESS_REASONS,
  answerOnly,
  DAILY_MATCHED_GAME_LIMIT_REASONS,
  DAILY_PUZZLE_LIMIT_REASONS,
  HOSTING_LIMIT_REASONS,
  tableAnswer,
} from '@product/permissions-shared/reasons';
import { resolveResourceRoles } from '@product/permissions-shared/resource-roles';
import { resolveSpaceRoles } from '@product/permissions-shared/space-roles';
import type { AppPolicy } from '@product/permissions-shared/world';
import { startedMatchedGameTimes } from './started-matched-games';

type Active = PolicyVersion<AppPolicyKey, AppLimit>;

function activePolicy(policy: AppPolicy): Active {
  return policyAt(policy, CASE_NOW_MS);
}

function subjectOf(
  active: Active,
  input: CaseInput,
  extraRoles: readonly string[] = []
): Subject {
  return resolveSubject(active, factsOf(input, CASE_NOW_MS), extraRoles);
}

export function accessApplicationLayer(
  policy: AppPolicy = DEFAULT_PERMISSION_POLICY
): DecisionLayer {
  return {
    observes: ['answer', 'reason'],
    decide: (input) => {
      const active = activePolicy(policy);
      const key = grantKeyOf(capabilityOf(input));
      return tableAnswer(
        decide(active, subjectOf(active, input), key),
        ACCESS_REASONS
      );
    },
  };
}

export function spaceRolesApplicationLayer(
  policy: AppPolicy = DEFAULT_PERMISSION_POLICY
): DecisionLayer {
  return {
    observes: ['answer', 'reason'],
    decide: (input) => {
      const active = activePolicy(policy);
      const roles = resolveSpaceRoles(spacePresenceOf(input));
      const key = grantKeyOf(capabilityOf(input));
      const subject = subjectOf(active, input, roles);
      const decision = decide(active, subject, key);
      if (decision.allowed) return { answer: 'yes', reason: 'none' };
      const canParticipate = decide(
        active,
        subject,
        PERMISSION.spacesParticipate
      ).allowed;
      const host = subjectOf(active, input, resolveSpaceRoles('host'));
      if (!decide(active, host, key).allowed)
        throw new Error('Even the host was refused ' + key);
      return {
        answer: 'no',
        reason: canParticipate ? 'only the host' : 'not in the space',
      };
    },
  };
}

export function resourceRolesApplicationLayer(
  scopeOf: (input: CaseInput, actorId: string) => AccessScope,
  policy: AppPolicy = DEFAULT_PERMISSION_POLICY
): DecisionLayer {
  return {
    observes: ['answer'],
    decide: (input) => {
      const active = activePolicy(policy);
      const actorId = 'decision-actor';
      const roles = resolveResourceRoles(actorId, scopeOf(input, actorId));
      const key = grantKeyOf(capabilityOf(input));
      return answerOnly(decide(active, subjectOf(active, input, roles), key));
    },
  };
}

export function hostingLimitApplicationLayer(
  policy: AppPolicy = DEFAULT_PERMISSION_POLICY
): DecisionLayer {
  return {
    observes: ['answer', 'reason'],
    decide: (input) => {
      const active = activePolicy(policy);
      const held = countInput(input, DMN_INPUT.open);
      return tableAnswer(
        decideLimit(active, subjectOf(active, input), LIMIT.hostedSpaces, held),
        HOSTING_LIMIT_REASONS
      );
    },
  };
}

export function dailyPuzzleLimitApplicationLayer(
  policy: AppPolicy = DEFAULT_PERMISSION_POLICY
): DecisionLayer {
  return {
    observes: ['answer', 'reason'],
    decide: (input) => {
      const active = activePolicy(policy);
      const subject = subjectOf(active, input);
      const quota = ACTION.puzzleRatedSolve;
      const window = quotaWindowOf(active, subject, quota, {
        nowMs: CASE_NOW_MS,
      });
      const used =
        window === undefined
          ? 0
          : unitsSince(startedEntries(input, CASE_NOW_MS), window.startMs);
      return tableAnswer(
        decideQuota(active, subject, quota, { used, nowMs: CASE_NOW_MS }),
        DAILY_PUZZLE_LIMIT_REASONS
      );
    },
  };
}

export function dailyMatchedGameLimitApplicationLayer(
  policy: AppPolicy = DEFAULT_PERMISSION_POLICY
): DecisionLayer {
  return {
    observes: ['answer', 'reason'],
    decide: (input) => {
      const active = activePolicy(policy);
      return tableAnswer(
        decideMatchedGameAllowance(active, subjectOf(active, input), {
          startedAt: startedMatchedGameTimes(input, CASE_NOW_MS),
          nowMs: CASE_NOW_MS,
        }),
        DAILY_MATCHED_GAME_LIMIT_REASONS
      );
    },
  };
}

function isInvitation(key: AppGrantKey): boolean {
  return (
    key === PERMISSION.friendsSendRequest || key === PERMISSION.spacesInviteUser
  );
}

export function scopedApplicationLayer(
  scopeOf: (input: CaseInput) => AccessScope
): DecisionLayer {
  return {
    observes: ['answer', 'reason'],
    decide(input) {
      const actorId = identityFor(personOf(input)).actorId;
      const policy = policyAt(DEFAULT_PERMISSION_POLICY, CASE_NOW_MS);
      const facts = factsOf(input, CASE_NOW_MS);
      const key = grantKeyOf(capabilityOf(input));
      const check = (scope: AccessScope) =>
        decideGrant({ actorId, policy, facts, key, scope });
      const scope = scopeOf(input);
      const decision = check(scope);
      if (decision.allowed) return { answer: 'yes', reason: 'none' };
      if (key === PERMISSION.spacesApplyTheme)
        return tableAnswer(decision, ACCESS_REASONS);
      if (scope.friendRequest)
        return tableAnswer(decision, {
          ...ACCESS_REASONS,
          not_granted: 'not theirs',
        });
      if (isInvitation(key)) {
        return tableAnswer(decision, {
          ...ACCESS_REASONS,
          restricted: 'not offered',
        });
      }
      const person = scope.person;
      if (!person) throw new Error('Missing profile scope');
      if (decision.reason === 'restricted')
        return { answer: 'no', reason: 'blocked' };
      if (!check({ person: { ...person, sections: {} } }).allowed) {
        if (
          !check({ person: { ...person, sections: {}, accountPrivate: false } })
            .allowed
        )
          throw new Error('Opening the profile did not isolate the refusal');
        return { answer: 'no', reason: 'private account' };
      }
      const friend = check({ person: { ...person, relation: 'friend' } });
      return {
        answer: 'no',
        reason: friend.allowed ? 'friends only' : 'hidden',
      };
    },
  };
}

export function dailyIdentityQuotaApplicationLayer(args: {
  readonly quota: AppQuota;
  readonly countInput: string;
  readonly deniedReason: string;
}): DecisionLayer {
  return {
    observes: ['answer', 'reason'],
    decide: (input) => {
      const policy = activePolicy(DEFAULT_PERMISSION_POLICY);
      const subject = resolveSubject(policy, factsOf(input, CASE_NOW_MS));
      const used = countInput(input, args.countInput);
      const decision = decideQuota(policy, subject, args.quota, {
        used,
        nowMs: CASE_NOW_MS,
      });
      return {
        answer: decision.allowed ? 'yes' : 'no',
        reason: decision.allowed ? 'none' : args.deniedReason,
      };
    },
  };
}

export function dailyBugReportLimitApplicationLayer(): DecisionLayer {
  return {
    observes: ['answer', 'reason'],
    decide: (input) => {
      const identity = identityFor(personOf(input));
      const authorized = input['authorized for administration'] === 'yes';
      const policy = activePolicy(
        authorized && identity.accountId !== null
          ? permissionPolicyForAdmins([identity.accountId])
          : DEFAULT_PERMISSION_POLICY
      );
      const subject = resolveSubject(policy, {
        ...factsOf(input, CASE_NOW_MS),
        ...(identity.accountId === null
          ? {}
          : { accountId: identity.accountId }),
      });
      const used = countInput(input, 'bug reports submitted today');
      const decision = decideQuota(policy, subject, ACTION.bugReportSubmit, {
        used,
        nowMs: CASE_NOW_MS,
      });
      return {
        answer: decision.allowed ? 'yes' : 'no',
        reason: decision.allowed ? 'none' : 'daily bug report limit reached',
      };
    },
  };
}

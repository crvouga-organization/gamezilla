import type { Facts } from '@platform/policy-shared/facts';
import type { PolicyVersion } from '@platform/policy-shared/policy';
import { resolveSubject, restrictedOf } from '@platform/policy-shared/resolve';
import type { Subject } from '@platform/policy-shared/subject';
import type { AccessScope, PersonScope } from './access-scope';
import {
  type AppLimit,
  type AppPolicyKey,
  type AppRole,
  ROLE,
} from './permission-catalog';
import { resolveSpaceRoles } from './space-roles';

export const PROFILE_SECTIONS = [
  'profile',
  'activity',
  'friends',
  'matches',
  'stats',
  'presence',
] as const;

export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

function heldBy(actorId: string, id: string | undefined): boolean {
  return actorId.trim().length > 0 && id === actorId;
}

export function resolveResourceRoles(
  actorId: string,
  scope?: AccessScope
): readonly AppRole[] {
  const request = scope?.friendRequest;
  const inControl = scope?.spaceInControl !== false;
  return [
    ...resolveSpaceRoles(scope?.spacePresence ?? null, inControl),
    ...(heldBy(actorId, scope?.puzzleOwnerId) ? [ROLE.puzzleAuthor] : []),
    ...(heldBy(actorId, scope?.puzzlePlayerId) ? [ROLE.puzzlePlayer] : []),
    ...(heldBy(actorId, request?.fromUserId) ? [ROLE.friendRequestSender] : []),
    ...(heldBy(actorId, request?.toUserId)
      ? [ROLE.friendRequestRecipient]
      : []),
    ...(inControl && heldBy(actorId, scope?.gameSessionCreatorId)
      ? [ROLE.gameSessionCreator]
      : []),
  ];
}

function personFacts(person: PersonScope): Facts {
  const sections = person.sections ?? {};
  return {
    relation: person.relation,
    friendInCommon: person.friendInCommon === true,
    accountPrivate: person.accountPrivate === true,
    friendRequestsFrom: person.friendRequestsFrom ?? 'everyone',
    spaceInvitesFrom: person.spaceInvitesFrom ?? 'everyone',
    ...Object.fromEntries(
      PROFILE_SECTIONS.map((section) => [
        `${section}Audience`,
        sections[section] ?? 'everyone',
      ])
    ),
  };
}

function admissionFacts(scope?: AccessScope): Facts {
  const admission = scope?.spaceAdmission;
  if (admission === undefined) return {};
  return {
    spaceVisibility: admission.visibility,
    spaceListed: admission.listed,
    spaceFriendOfHost: admission.friendOfHost,
    spacePresence: scope?.spacePresence ?? null,
  };
}

function resolveScopeFacts(scope?: AccessScope): Facts {
  return {
    ...admissionFacts(scope),
    controlsSpace:
      scope?.spacePresence === 'host' && scope.spaceInControl !== false,
    ...(scope?.spaceInControl === false
      ? { spaceInControl: false, spacePresence: scope.spacePresence ?? null }
      : {}),
    ...(scope?.person === undefined ? {} : personFacts(scope.person)),
  };
}

export function resolveScopedSubject(args: {
  readonly policy: PolicyVersion<AppPolicyKey, AppLimit>;
  readonly facts: Facts;
  readonly actorId: string;
  readonly scope?: AccessScope | undefined;
}): Subject {
  return resolveSubject(
    args.policy,
    { ...args.facts, ...resolveScopeFacts(args.scope) },
    resolveResourceRoles(args.actorId, args.scope)
  );
}

export function isRestrictedInScope(args: {
  readonly policy: PolicyVersion<AppPolicyKey, AppLimit>;
  readonly key: AppPolicyKey;
  readonly scope: AccessScope;
}): boolean {
  return restrictedOf(args.policy, {
    roles: [],
    facts: resolveScopeFacts(args.scope),
  }).has(args.key);
}

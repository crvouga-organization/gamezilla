import {
  decideGrantsForActor,
  quotaLimitForActor,
  quotaLimitForRole,
} from '@libs/permissions-shared-ts/decide-for-actor';
import {
  ACTION,
  type AppRole,
  PERMISSION,
  ROLE,
} from '@libs/permissions-shared-ts/permission-catalog';
import type { AccessReader } from '@libs/permissions-shared-ts/read-access';

export type BugReporterTrust = 'guest' | 'member' | 'developer';

export type BugReporter = {
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
};

const TRUST_ROLE: Readonly<Record<BugReporterTrust, AppRole>> = {
  guest: ROLE.planGuest,
  member: ROLE.planFree,
  developer: ROLE.admin,
};

export function bugReportDailyLimitForTrust(
  trust: BugReporterTrust
): number | null {
  return quotaLimitForRole(TRUST_ROLE[trust], ACTION.bugReportSubmit);
}

export function bugReportDailyLimitOnServer(
  db: AccessReader,
  args: { readonly actor: BugReporter | null; readonly nowMs: number }
): Promise<number | null> {
  const { actor } = args;
  const anonymous = actor === null || actor.isAnon || actor.accountId === null;
  return quotaLimitForActor(db, {
    identity: {
      actorId: actor?.deviceId ?? '',
      accountId: anonymous ? null : actor.accountId,
      isAnon: anonymous,
    },
    quota: ACTION.bugReportSubmit,
    nowMs: args.nowMs,
    clientAtMs: args.nowMs,
  });
}

export async function bugReporterTrustOnServer(
  db: AccessReader,
  args: { readonly actor: BugReporter | null; readonly nowMs: number }
): Promise<BugReporterTrust> {
  const { actor } = args;
  if (actor === null || actor.isAnon || actor.accountId === null)
    return 'guest';
  const granted = await decideGrantsForActor(db, {
    identity: {
      actorId: actor.deviceId,
      accountId: actor.accountId,
      isAnon: false,
    },
    keys: [PERMISSION.adminAccess],
    nowMs: args.nowMs,
    clientAtMs: args.nowMs,
  });
  return granted.includes(PERMISSION.adminAccess) ? 'developer' : 'member';
}

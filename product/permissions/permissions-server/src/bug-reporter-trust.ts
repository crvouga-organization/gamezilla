import { quotaLimitForActor } from '@product/permissions-shared/decide-for-actor';
import {
  ACTION,
  type AppRole,
  ROLE,
} from '@product/permissions-shared/permission-catalog';
import { quotaLimitForRole } from '@product/permissions-shared/permission-policy';
import type { AccessReader } from '@product/permissions-shared/read-access';
import { canAdminister } from './decide-on-server';

export type BugReporterTrust = 'guest' | 'member' | 'developer';

export type BugReporter = {
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
};

const TRUST_ROLE: Readonly<Record<BugReporterTrust, AppRole>> = {
  guest: ROLE.guest,
  member: ROLE.account,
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
  const admin = await canAdminister(
    db,
    { actorId: actor.deviceId, accountId: actor.accountId, isAnon: false },
    args.nowMs
  );
  return admin ? 'developer' : 'member';
}

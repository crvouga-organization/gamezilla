import sql from '@platform/sql-shared/sql';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  decideLimitForActor,
  decideLimitFromAccess,
} from '@product/permissions-shared/decide-for-actor';
import { LIMIT } from '@product/permissions-shared/permission-catalog';
import {
  type AccessSnapshot,
  readAccess,
} from '@product/permissions-shared/read-access';
import { stopSpace } from './space-mutation-helpers';

export type LiveHosted = {
  readonly id: string;
  readonly created_at: string | Date | null;
};

function isStartedBefore(at: string, other: LiveHosted): boolean {
  return (
    other.created_at !== null &&
    Date.parse(at) < new Date(other.created_at).getTime()
  );
}

export function readLiveHostedSpaces(
  tx: MutationDb,
  args: { readonly spaceId: string; readonly memberId: string }
): Promise<LiveHosted[]> {
  return tx.query<LiveHosted>(sql`
    SELECT spaces.id, spaces.created_at
    FROM spaces
    WHERE spaces.stopped_at IS NULL
      AND spaces.ended_at IS NULL
      AND spaces.deleted_at IS NULL
      AND spaces.host_member_id = ${args.memberId}
      AND spaces.id <> ${args.spaceId}
    UNION
    SELECT spaces.id, spaces.created_at
    FROM spaces
    WHERE spaces.stopped_at IS NULL
      AND spaces.ended_at IS NULL
      AND spaces.deleted_at IS NULL
      AND spaces.host_account_id = ${args.memberId}
      AND spaces.id <> ${args.spaceId}
    ORDER BY created_at ASC NULLS LAST, id ASC
  `);
}

export function readHostedLimitAccess(
  tx: MutationDb,
  env: MutationEnv
): Promise<AccessSnapshot> {
  const nowMs = (env.serverNow ?? env.now)().getTime();
  return readAccess(tx, env, nowMs);
}

export async function reconcileHostedLimit(
  tx: MutationDb,
  env: MutationEnv,
  args: {
    readonly spaceId: string;
    readonly memberId: string;
    readonly now: string;
    readonly others?: readonly LiveHosted[];
    readonly access?: AccessSnapshot;
  }
): Promise<'ok' | 'collapsed'> {
  const nowMs = (env.serverNow ?? env.now)().getTime();
  const clientAtMs = Math.min(env.now().getTime(), nowMs);
  const others =
    args.others ??
    (await readLiveHostedSpaces(tx, {
      spaceId: args.spaceId,
      memberId: args.memberId,
    }));
  const decision =
    args.access === undefined
      ? await decideLimitForActor(tx, {
          identity: env,
          limit: LIMIT.hostedSpaces,
          used: others.length,
          nowMs,
          clientAtMs,
        })
      : decideLimitFromAccess(args.access, {
          limit: LIMIT.hostedSpaces,
          used: others.length,
          clientAtMs,
        });
  if (decision.allowed) return 'ok';
  const authoritativeNow =
    env.serverNow !== undefined ? env.serverNow().toISOString() : args.now;
  const earliest = others[0];
  if (earliest !== undefined && isStartedBefore(authoritativeNow, earliest)) {
    for (const other of others) await stopSpace(tx, env, other.id);
    return 'collapsed';
  }
  throw new MutationError(
    decision.reason ?? 'limit_reached',
    `Limit reached: ${LIMIT.hostedSpaces}`,
    { decision }
  );
}

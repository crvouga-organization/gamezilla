import {
  decideLimitForActor,
  decideLimitFromAccess,
} from '@libs/permissions-shared-ts/decide-for-actor';
import { LIMIT } from '@libs/permissions-shared-ts/permission-catalog';
import {
  type AccessSnapshot,
  readAccess,
} from '@libs/permissions-shared-ts/read-access';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type {
  MutationDb,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { stopSpace } from './space-mutation-helpers';

export type LiveHosted = { readonly id: string; readonly created_at: string };

export function readLiveHostedSpaces(
  tx: MutationDb,
  args: { readonly spaceId: string; readonly memberId: string }
): Promise<LiveHosted[]> {
  return tx.query<LiveHosted>(sql`
    SELECT id, created_at
    FROM spaces
    WHERE (stopped_at IS NULL AND ended_at IS NULL)
      AND deleted_at IS NULL
      AND (host_member_id = ${args.memberId} OR host_account_id = ${args.memberId})
      AND id <> ${args.spaceId}
    ORDER BY created_at ASC NULLS LAST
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
  if (earliest !== undefined && authoritativeNow < earliest.created_at) {
    for (const other of others) await stopSpace(tx, env, other.id);
    return 'collapsed';
  }
  throw new MutationError(
    decision.reason ?? 'limit_reached',
    `Limit reached: ${LIMIT.hostedSpaces}`,
    { decision }
  );
}

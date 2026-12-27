import { deleteWaitingIdsQuery } from '@platform/matchmaking-sql-shared/matchmaker-queries';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import * as z from 'zod';
import {
  multiplayerSpaceControl,
  requireMultiplayerDeviceControl,
} from './multiplayer-device-control';

export const SEARCH_LEASE_MS = 30_000;

export const renewOpponentSearchMutation = defineMutation({
  name: 'renewOpponentSearch',
  startedByApp: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.object({
    spaceId: z.string().min(1),
    searchId: z.string().min(1),
    spaceControl: multiplayerSpaceControl.optional(),
  }),
  async run(ctx, args) {
    if (!ctx.env.serverNow) return;
    await requireMultiplayerDeviceControl(ctx, args);
    const now = ctx.env.serverNow().getTime();
    await ctx.tx.run(sql`
      UPDATE chess_opponent_searches
      SET lease_until_ms = ${now + SEARCH_LEASE_MS}, updated_at = ${new Date(now).toISOString()}
      WHERE owner_id = ${ctx.env.actorId} AND search_id = ${args.searchId}
        AND space_id = ${args.spaceId} AND standing = 'waiting'
        AND deleted_at IS NULL AND lease_until_ms > ${now}
        AND EXISTS (SELECT 1 FROM spaces WHERE id = ${args.spaceId}
          AND host_member_id = ${ctx.env.actorId} AND stopped_at IS NULL
          AND ended_at IS NULL AND deleted_at IS NULL)`);
  },
});

export async function endSpaceSearches(
  tx: SqlTx,
  spaceId: string,
  memberId: string | null,
  nowMs: number
): Promise<string[]> {
  const searches = await tx.query(sql<{ search_id: string }>`
    SELECT search_id FROM chess_opponent_searches
    WHERE space_id = ${spaceId} AND standing = 'waiting' AND deleted_at IS NULL
    ${memberId === null ? sql`` : sql`AND owner_id = ${memberId}`}`);
  if (!searches.length) return [];
  const nowIso = new Date(nowMs).toISOString();
  const ids = searches.map((row) => row.search_id);
  await tx.run(deleteWaitingIdsQuery({ ids, nowMs, nowIso }));
  const owners = await tx.query(sql<{ owner_id: string }>`
    UPDATE chess_opponent_searches SET standing = 'ended', observed_at_ms = ${nowMs}, updated_at = ${nowIso}
    WHERE space_id = ${spaceId} AND search_id IN (${join(ids)}) AND standing = 'waiting'
      AND deleted_at IS NULL RETURNING owner_id`);
  return owners.map((row) => row.owner_id);
}

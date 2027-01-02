import { asKeyword } from '@platform/keyword-shared/keyword';
import { deleteWaitingIdsQuery } from '@platform/matchmaking-sql-shared/matchmaker-queries';
import { readCurrent } from '@platform/matchmaking-sql-shared/search-read';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { OPPONENT_TIME_CONTROL_KEY } from '@product/game-matchmaking-search-shared/search-config';
import * as z from 'zod';
import {
  askedStakes,
  OPPONENT_STAKES_KEY,
  type PlayStakes,
} from './match-choice';
import {
  multiplayerSpaceControl,
  requireMultiplayerDeviceControl,
} from './multiplayer-device-control';

export const SEARCH_LEASE_MS = 30_000;

export async function projectFormedOpponentSearches(
  tx: SqlTx,
  args: {
    readonly participantIds: readonly string[];
    readonly participants?: readonly {
      readonly id: string;
      readonly ownerId: string;
      readonly joinedAtMs: number;
      readonly formulas?: unknown;
    }[];
    readonly matchId: string;
    readonly timeControl: string;
    readonly nowMs: number;
  }
): Promise<void> {
  const iso = new Date(args.nowMs).toISOString();
  if (
    args.participants !== undefined &&
    args.participants.length > 0 &&
    args.participants.every((p) => p.formulas !== undefined)
  ) {
    await tx.run(sql`INSERT INTO chess_opponent_searches
      (id, owner_id, search_id, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control, created_at, updated_at, deleted_at)
      VALUES ${join(
        args.participants.map(
          (p) =>
            sql`(${p.ownerId}, ${p.ownerId}, ${p.id}, ${'matched'}, ${args.matchId}, ${p.joinedAtMs},
              ${args.nowMs}, ${JSON.stringify(p.formulas)}, ${args.timeControl}, ${iso}, ${iso}, ${null})`
        )
      )}
      ON CONFLICT (id) DO UPDATE SET search_id = excluded.search_id, standing = excluded.standing,
        match_id = excluded.match_id, joined_at_ms = excluded.joined_at_ms,
        observed_at_ms = excluded.observed_at_ms, formulas = excluded.formulas,
        time_control = excluded.time_control, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`);
    return;
  }
  const participantIds: readonly string[] = args.participantIds;
  await tx.run(sql`INSERT INTO chess_opponent_searches
    (id, owner_id, search_id, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control, created_at, updated_at, deleted_at)
    SELECT w.owner_id, w.owner_id, w.id, ${'matched'}, ${args.matchId}, w.joined_at,
      w.ended_at, w.formulas, ${args.timeControl}, ${iso}, ${iso}, ${null}
    FROM matchmaking_waiting w JOIN matchmaking_owners o ON o.id = w.owner_id AND o.current_id = w.id
    WHERE w.id IN (${join(participantIds)})
    ON CONFLICT (id) DO UPDATE SET search_id = excluded.search_id, standing = excluded.standing,
      match_id = excluded.match_id, joined_at_ms = excluded.joined_at_ms,
      observed_at_ms = excluded.observed_at_ms, formulas = excluded.formulas,
      time_control = excluded.time_control, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`);
}

export async function writeStartedOpponentSearchProjection(
  tx: SqlTx,
  args: {
    readonly ownerId: string;
    readonly participantId: string;
    readonly spaceId: string | null;
    readonly joinedAtMs: number;
    readonly observedAtMs: number;
    readonly formulas: unknown;
    readonly timeControl: string;
    readonly stakes: PlayStakes;
  }
): Promise<void> {
  const iso = new Date(args.observedAtMs).toISOString();
  await tx.run(sql`INSERT INTO chess_opponent_searches
    (id, owner_id, search_id, space_id, lease_until_ms, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control, stakes, created_at, updated_at, deleted_at)
    VALUES (${args.ownerId}, ${args.ownerId}, ${args.participantId}, ${args.spaceId}, ${args.joinedAtMs + SEARCH_LEASE_MS}, ${'waiting'}, ${null},
      ${args.joinedAtMs}, ${args.observedAtMs}, ${JSON.stringify(args.formulas)}, ${args.timeControl}, ${args.stakes}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO UPDATE SET space_id = excluded.space_id, lease_until_ms = excluded.lease_until_ms, search_id = excluded.search_id, standing = excluded.standing,
      match_id = excluded.match_id, joined_at_ms = excluded.joined_at_ms,
      observed_at_ms = excluded.observed_at_ms, formulas = excluded.formulas,
      time_control = COALESCE(excluded.time_control, chess_opponent_searches.time_control),
      stakes = COALESCE(excluded.stakes, chess_opponent_searches.stakes),
      updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`);
}

export async function projectOpponentSearch(
  tx: SqlTx,
  ownerId: string,
  nowMs: number
): Promise<void> {
  const search = await readCurrent(tx, ownerId, nowMs);
  if (search === null) return;
  const standing = search.result?.status ?? 'ended';
  const matchId =
    search.result?.status === 'matched' ? search.result.matchId : null;
  const control = search.result?.data[asKeyword(OPPONENT_TIME_CONTROL_KEY)];
  const timeControl = typeof control === 'string' ? control : null;
  const asked = search.result?.data[asKeyword(OPPONENT_STAKES_KEY)];
  const stakes =
    search.result === null || search.result === undefined
      ? null
      : askedStakes(asked);
  const iso = new Date(nowMs).toISOString();
  await tx.run(sql`INSERT INTO chess_opponent_searches
    (id, owner_id, search_id, standing, match_id, joined_at_ms, observed_at_ms, formulas, time_control, stakes, created_at, updated_at, deleted_at)
    VALUES (${ownerId}, ${ownerId}, ${search.participantId}, ${standing}, ${matchId},
      ${search.joinedAtMs}, ${search.observedAtMs}, ${JSON.stringify(search.formulas)}, ${timeControl}, ${stakes}, ${iso}, ${iso}, ${null})
    ON CONFLICT (id) DO UPDATE SET search_id = excluded.search_id, standing = excluded.standing,
      match_id = excluded.match_id, joined_at_ms = excluded.joined_at_ms,
      observed_at_ms = excluded.observed_at_ms, formulas = excluded.formulas,
      time_control = COALESCE(excluded.time_control, chess_opponent_searches.time_control),
      stakes = COALESCE(excluded.stakes, chess_opponent_searches.stakes),
      updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`);
}

export const renewOpponentSearchMutation = defineMutation({
  name: 'renewOpponentSearch',
  startedByApp: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.object({
    spaceId: z.string().min(1).optional(),
    searchId: z.string().min(1),
    spaceControl: multiplayerSpaceControl.optional(),
  }),
  async run(ctx, args) {
    if (!ctx.env.serverNow) return;
    await requireMultiplayerDeviceControl(ctx, args);
    const now = ctx.env.serverNow().getTime();
    const updated =
      args.spaceId === undefined
        ? await ctx.tx.query(sql<{ readonly id: string }>`
            UPDATE chess_opponent_searches
            SET lease_until_ms = ${now + SEARCH_LEASE_MS}, updated_at = ${new Date(now).toISOString()}
            WHERE owner_id = ${ctx.env.actorId} AND search_id = ${args.searchId}
              AND space_id IS NULL AND standing = 'waiting'
              AND deleted_at IS NULL AND lease_until_ms > ${now}
            RETURNING *`)
        : await ctx.tx.query(sql<{ readonly id: string }>`
            UPDATE chess_opponent_searches
            SET lease_until_ms = ${now + SEARCH_LEASE_MS}, updated_at = ${new Date(now).toISOString()}
            WHERE owner_id = ${ctx.env.actorId} AND search_id = ${args.searchId}
              AND space_id = ${args.spaceId} AND standing = 'waiting'
              AND deleted_at IS NULL AND lease_until_ms > ${now}
              AND EXISTS (SELECT 1 FROM spaces WHERE id = ${args.spaceId}
                AND host_member_id = ${ctx.env.actorId} AND stopped_at IS NULL
                AND ended_at IS NULL AND deleted_at IS NULL)
            RETURNING *`);
    if (updated.length > 0) return;
    const rows = await ctx.tx.query(sql<{ readonly space_id: string | null }>`
      SELECT space_id FROM chess_opponent_searches
      WHERE owner_id = ${ctx.env.actorId} AND search_id = ${args.searchId}
        AND standing = 'waiting' AND deleted_at IS NULL
      LIMIT 1`);
    const row = rows[0];
    if (row !== undefined && (row.space_id ?? undefined) !== args.spaceId) {
      throw new MutationError(
        'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
        'Use this device before changing the game.'
      );
    }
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
      AND deleted_at IS NULL RETURNING *`);
  return owners.map((row) => row.owner_id);
}

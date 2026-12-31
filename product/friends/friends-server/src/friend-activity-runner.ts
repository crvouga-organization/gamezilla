import sql, { type Sql } from '@platform/sql-shared/sql';
import { wireInstant } from '@platform/sync-engine-results-shared/result-values';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  FRIEND_ACTIVITY_LIMIT,
  friendActivity,
  type RecentPlay,
} from '@product/friends-shared/friend-activity-query';
import {
  matchDrawn,
  matchWinners,
} from '@product/game-matchmaking-shared/match-winners';
import {
  type ScopedDecider,
  scopedDeciderForActor,
} from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { privacyFromRow } from './social-privacy-db';
import { viewerBlockJoins } from './space-activity-sql';

const FRIENDS_CHECKED = 32;
const MONTH_MS = 30 * 86_400_000;

function friendsOf(viewer: string) {
  return sql`below AS (
    SELECT user_low AS id FROM friends_friendships
    WHERE user_high = ${viewer} AND deleted_at IS NULL
    ORDER BY user_low LIMIT ${FRIENDS_CHECKED}
  ), above AS (
    SELECT user_high AS id FROM friends_friendships
    WHERE user_low = ${viewer} AND deleted_at IS NULL
    ORDER BY user_high LIMIT (SELECT ${FRIENDS_CHECKED} - COUNT(*) FROM below)
  ), peers AS (
    SELECT id FROM below UNION ALL SELECT id FROM above
  ), visible AS (
    SELECT p.id AS fid, ps.account_private, ps.profile_visibility, ps.activity_visibility,
      ps.matches_visibility, ps.space_invites_policy
    FROM peers INNER JOIN profile AS p ON p.id = peers.id AND p.deleted_at IS NULL
    LEFT JOIN profile_privacy_settings AS ps ON ps.owner_id = p.id AND ps.deleted_at IS NULL
    ${viewerBlockJoins(viewer, sql`p.id`)}
    WHERE by_viewer.id IS NULL AND by_person.id IS NULL
  )`;
}

function latestGame(
  side: GameSide,
  column: Sql<unknown>,
  since: string,
  now: string
) {
  return sql`
    UNION ALL SELECT f.fid, g.game_id, g.ended_at AS played_at, ${side} AS seat, g.outcome, g.winners
    FROM visible AS f INNER JOIN game_finished_sessions AS g ON g.id = (
      SELECT id FROM game_finished_sessions
      WHERE ${column} = f.fid AND deleted_at IS NULL AND ended_at BETWEEN ${since} AND ${now}
      ORDER BY ended_at DESC, id DESC LIMIT 1
    )`;
}

function recentActivity(viewer: string, since: string, now: string) {
  return sql`WITH ${friendsOf(viewer)}, latest AS (
    SELECT f.fid, l.game_id, l.created_at AS played_at, 'lesson' AS seat, NULL AS outcome, NULL AS winners
    FROM visible AS f INNER JOIN game_lesson_completions AS l ON l.id = (
      SELECT id FROM game_lesson_completions
      WHERE owner_id = f.fid AND deleted_at IS NULL AND created_at BETWEEN ${since} AND ${now}
      ORDER BY created_at DESC, id DESC LIMIT 1
    )
    ${latestGame('white', sql`white_id`, since, now)}
    ${latestGame('black', sql`black_id`, since, now)}
    ${latestGame('red', sql`red_id`, since, now)}
    ${latestGame('blue', sql`blue_id`, since, now)}
  )
  SELECT a.fid, a.game_id, a.played_at, a.seat, a.outcome, a.winners,
    f.account_private, f.profile_visibility, f.activity_visibility, f.matches_visibility, f.space_invites_policy
  FROM latest AS a INNER JOIN visible AS f ON f.fid = a.fid
  ORDER BY a.played_at DESC, a.fid ASC, a.seat ASC`;
}

type Row = Record<string, unknown>;

function kindOf(row: Row): RecentPlay['kind'] {
  const seat = String(row['seat']);
  if (seat === 'lesson') return 'lesson';
  const ending = {
    outcome: String(row['outcome']),
    winners: typeof row['winners'] === 'string' ? row['winners'] : null,
  };
  if (matchWinners(ending).some((side) => side === seat)) return 'won';
  return matchDrawn(ending) ? 'draw' : 'played';
}

function sharedPlay(row: Row, decide: ScopedDecider): RecentPlay | null {
  const settings = privacyFromRow(row);
  const scope = {
    person: {
      relation: 'friend' as const,
      accountPrivate: settings.accountPrivate,
      spaceInvitesFrom: settings.spaceInvitesPolicy,
      sections: {
        profile: settings.profileVisibility,
        activity: settings.activityVisibility,
        matches: settings.matchesVisibility,
      },
    },
  };
  if (
    !decide(PERMISSION.profileView, scope).allowed ||
    !decide(PERMISSION.profileViewActivity, scope).allowed ||
    (row['seat'] !== 'lesson' &&
      !decide(PERMISSION.profileViewMatches, scope).allowed)
  )
    return null;
  return {
    userId: String(row['fid']),
    gameId: String(row['game_id']),
    kind: kindOf(row),
    at: wireInstant(row['played_at']),
    canInvite: decide(PERMISSION.spacesInviteUser, scope).allowed,
  };
}

async function viewer({ db, env }: QueryCtx) {
  const nowMs = env.now().getTime();
  const decide = await scopedDeciderForActor(db, {
    identity: env,
    nowMs,
    clientAtMs: nowMs,
  });
  return decide(PERMISSION.friendsUse).allowed ? decide : null;
}

export const friendActivityRunner = implementQuery(friendActivity, {
  singleStatement: true,
  async authorize(ctx) {
    return (await viewer(ctx)) !== null;
  },
  async run(ctx) {
    const decide = await viewer(ctx);
    if (!decide) return { items: [] };
    const { db, env } = ctx;
    const now = env.now();
    const rows = await db.query(
      recentActivity(
        env.actorId,
        new Date(now.getTime() - MONTH_MS).toISOString(),
        now.toISOString()
      )
    );
    const latest = new Map<string, RecentPlay>();
    for (const row of rows) {
      if (latest.has(String(row['fid']))) continue;
      const item = sharedPlay(row, decide);
      if (item !== null) latest.set(item.userId, item);
      if (latest.size === FRIEND_ACTIVITY_LIMIT) break;
    }
    return { items: [...latest.values()] };
  },
});

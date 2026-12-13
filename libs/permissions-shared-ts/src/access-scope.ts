import type { Sql, SqlFragment } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { SpacePresenceRole } from './permission-catalog';
import type { AccessReader } from './read-access';
import { PROFILE_SECTIONS, type ProfileSection } from './resource-roles';

type Row = Record<string, unknown>;

export type PersonRelation = 'self' | 'friend' | 'other' | 'blocked';

export type AudienceLevel = 'everyone' | 'friends' | 'nobody';

export type { ProfileSection } from './resource-roles';

export type PersonScope = {
  readonly relation: PersonRelation;
  readonly friendInCommon?: boolean;
  readonly accountPrivate?: boolean;
  readonly friendRequestsFrom?: 'everyone' | 'friends_of_friends' | 'nobody';
  readonly spaceInvitesFrom?: AudienceLevel;
  readonly sections?: Readonly<Partial<Record<ProfileSection, AudienceLevel>>>;
};

export type FriendRequestScope = {
  readonly fromUserId: string;
  readonly toUserId: string;
};

export type SpaceAdmission = {
  readonly visibility: string;
  readonly listed: boolean;
  readonly friendOfHost: boolean;
};

export type AccessScope = {
  readonly spacePresence?: SpacePresenceRole | null;
  readonly spaceAdmission?: SpaceAdmission;
  readonly puzzleOwnerId?: string;
  readonly puzzlePlayerId?: string;
  readonly friendRequest?: FriendRequestScope;
  readonly person?: PersonScope;
  readonly gameSessionCreatorId?: string;
};

const MISSING_RELATION = /no such table|relation "[^"]+" does not exist/;

async function rowsOrEmpty(
  db: AccessReader,
  statement: Sql<Row>
): Promise<readonly Row[]> {
  try {
    return await db.query(statement);
  } catch (error) {
    if (MISSING_RELATION.test(String(error))) return [];
    throw error;
  }
}

function audienceOf(value: unknown): AudienceLevel {
  return value === 'friends' || value === 'nobody' ? value : 'everyone';
}

function friendRequestsOf(
  value: unknown
): NonNullable<PersonScope['friendRequestsFrom']> {
  return value === 'friends_of_friends' || value === 'nobody'
    ? value
    : 'everyone';
}

function flagOf(value: unknown): boolean {
  return value === true || value === 1;
}

function privacyOf(
  row: Row | undefined
): Omit<PersonScope, 'relation' | 'friendInCommon'> {
  const sections: Partial<Record<ProfileSection, AudienceLevel>> = {};
  for (const section of PROFILE_SECTIONS) {
    sections[section] = audienceOf(row?.[`${section}_visibility`]);
  }
  return {
    accountPrivate: flagOf(row?.['account_private']),
    friendRequestsFrom: friendRequestsOf(row?.['friend_requests_policy']),
    spaceInvitesFrom: audienceOf(row?.['space_invites_policy']),
    sections,
  };
}

function pairOf(a: string, b: string): readonly [string, string] {
  return a < b ? [a, b] : [b, a];
}

type PersonFacts = {
  readonly blocked: SqlFragment;
  readonly friend: SqlFragment;
  readonly friendInCommon: SqlFragment;
};

function friendInCommonSql(viewerId: string, targetId: string): SqlFragment {
  return sql`
    SELECT 1 AS hit
    FROM friends_friendships AS viewer
    INNER JOIN friends_friendships AS target
      ON (CASE WHEN viewer.user_low = ${viewerId} THEN viewer.user_high ELSE viewer.user_low END)
       = (CASE WHEN target.user_low = ${targetId} THEN target.user_high ELSE target.user_low END)
    WHERE viewer.deleted_at IS NULL
      AND target.deleted_at IS NULL
      AND (viewer.user_low = ${viewerId} OR viewer.user_high = ${viewerId})
      AND (target.user_low = ${targetId} OR target.user_high = ${targetId})
    LIMIT 1
  `;
}

function personFactsOf(viewerId: string, targetId: string): PersonFacts {
  const [low, high] = pairOf(viewerId, targetId);
  return {
    blocked: sql`
      SELECT 1 AS hit FROM friends_blocks
      WHERE deleted_at IS NULL AND blocker_id = ${viewerId} AND blocked_id = ${targetId}
      UNION ALL
      SELECT 1 AS hit FROM friends_blocks
      WHERE deleted_at IS NULL AND blocker_id = ${targetId} AND blocked_id = ${viewerId}
      LIMIT 1
    `,
    friend: sql`
      SELECT 1 AS hit FROM friends_friendships
      WHERE user_low = ${low} AND user_high = ${high} AND deleted_at IS NULL
      LIMIT 1
    `,
    friendInCommon: friendInCommonSql(viewerId, targetId),
  };
}

const PRIVACY_COLUMNS = sql`
  ps.account_private, ps.profile_visibility, ps.activity_visibility,
  ps.friends_visibility, ps.matches_visibility, ps.stats_visibility,
  ps.presence_visibility, ps.friend_requests_policy, ps.space_invites_policy
`;

function blockedExists(viewerId: string, targetId: string) {
  return sql`EXISTS (
    SELECT 1 FROM friends_blocks
    WHERE deleted_at IS NULL
      AND (
        (blocker_id = ${viewerId} AND blocked_id = ${targetId})
        OR (blocker_id = ${targetId} AND blocked_id = ${viewerId})
      )
  )`;
}

function friendPairExists(low: string, high: string) {
  return sql`EXISTS (
    SELECT 1 FROM friends_friendships
    WHERE user_low = ${low} AND user_high = ${high} AND deleted_at IS NULL
  )`;
}

function friendInCommonExists(viewerId: string, targetId: string) {
  return sql`EXISTS (
    SELECT 1
    FROM friends_friendships AS viewer
    INNER JOIN friends_friendships AS target
      ON (CASE WHEN viewer.user_low = ${viewerId} THEN viewer.user_high ELSE viewer.user_low END)
       = (CASE WHEN target.user_low = ${targetId} THEN target.user_high ELSE target.user_low END)
    WHERE viewer.deleted_at IS NULL
      AND target.deleted_at IS NULL
      AND (viewer.user_low = ${viewerId} OR viewer.user_high = ${viewerId})
      AND (target.user_low = ${targetId} OR target.user_high = ${targetId})
  )`;
}

function combinedFactsSql(viewerId: string, targetId: string): Sql<Row> {
  const [low, high] = pairOf(viewerId, targetId);
  return sql<Row>`
    WITH anchor AS (
      SELECT id FROM profile_privacy_settings
      WHERE owner_id = ${targetId} AND deleted_at IS NULL
      UNION ALL
      SELECT ${targetId} AS id
      WHERE NOT EXISTS (
        SELECT 1 FROM profile_privacy_settings
        WHERE owner_id = ${targetId} AND deleted_at IS NULL
      )
    )
    SELECT
      ${blockedExists(viewerId, targetId)} AS is_blocked,
      ${friendPairExists(low, high)} AS is_friend,
      ${friendInCommonExists(viewerId, targetId)} AS has_friend_in_common,
      ${PRIVACY_COLUMNS}
    FROM anchor
    LEFT JOIN profile_privacy_settings AS ps
      ON ps.id = anchor.id AND ps.owner_id = ${targetId} AND ps.deleted_at IS NULL
    ORDER BY anchor.id ASC, ps.id ASC
    LIMIT 1
  `;
}

async function readCombinedFacts(
  db: AccessReader,
  viewerId: string,
  targetId: string
): Promise<Row> {
  const rows = await db.query(combinedFactsSql(viewerId, targetId));
  return rows[0] ?? {};
}

async function factOrFalse(
  db: AccessReader,
  fact: SqlFragment
): Promise<boolean> {
  const rows = await rowsOrEmpty(db, sql<Row>`${fact}`);
  return rows.length > 0;
}

async function readSeparateFacts(
  db: AccessReader,
  facts: PersonFacts,
  targetId: string
): Promise<Row> {
  const [blocked, friend, friendInCommon, privacy] = await Promise.all([
    factOrFalse(db, facts.blocked),
    factOrFalse(db, facts.friend),
    factOrFalse(db, facts.friendInCommon),
    rowsOrEmpty(
      db,
      sql<Row>`
        SELECT ${PRIVACY_COLUMNS}
        FROM profile_privacy_settings AS ps
        WHERE ps.owner_id = ${targetId} AND ps.deleted_at IS NULL
        ORDER BY ps.id ASC
        LIMIT 1
      `
    ),
  ]);
  return {
    ...privacy[0],
    is_blocked: blocked,
    is_friend: friend,
    has_friend_in_common: friendInCommon,
  };
}

async function readFacts(
  db: AccessReader,
  facts: PersonFacts,
  viewerId: string,
  targetId: string
): Promise<Row> {
  try {
    return await readCombinedFacts(db, viewerId, targetId);
  } catch (error) {
    if (!MISSING_RELATION.test(String(error))) throw error;
    return readSeparateFacts(db, facts, targetId);
  }
}

function relationFrom(row: Row, isSelf: boolean): PersonRelation {
  if (isSelf) return 'self';
  if (flagOf(row['is_blocked'])) return 'blocked';
  return flagOf(row['is_friend']) ? 'friend' : 'other';
}

export async function readPersonScope(
  db: AccessReader,
  args: { readonly viewerId: string; readonly targetId: string }
): Promise<PersonScope> {
  const row = await readFacts(
    db,
    personFactsOf(args.viewerId, args.targetId),
    args.viewerId,
    args.targetId
  );
  return {
    relation: relationFrom(row, args.viewerId === args.targetId),
    friendInCommon: flagOf(row['has_friend_in_common']),
    ...privacyOf(row),
  };
}

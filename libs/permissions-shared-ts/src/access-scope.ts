import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadSharing,
  requestReadVersion,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql, SqlFragment } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { DEFAULT_QUERY_LIMIT } from '@pkgs/sync-engine-shared-ts/queries-types';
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

type SpaceAdmission = {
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

function friendshipIds(userId: string): SqlFragment {
  return sql`
    SELECT user_high AS fid FROM friends_friendships
    WHERE user_low = ${userId} AND deleted_at IS NULL
    UNION ALL
    SELECT user_low AS fid FROM friends_friendships
    WHERE user_high = ${userId} AND deleted_at IS NULL
  `;
}

function friendInCommonSql(viewerId: string, targetId: string): SqlFragment {
  return sql`
    WITH viewer_friends AS (${friendshipIds(viewerId)}),
      target_friends AS (${friendshipIds(targetId)})
    SELECT 1 AS hit
    FROM viewer_friends AS viewer_side
    INNER JOIN target_friends AS target_side
      ON target_side.fid = viewer_side.fid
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

function blockedFact(viewerId: string, targetId: string): SqlFragment {
  return sql`
    SELECT MIN(1) AS hit FROM (
      SELECT 1 AS marker FROM friends_blocks
      WHERE deleted_at IS NULL
        AND blocker_id = ${viewerId} AND blocked_id = ${targetId}
      UNION ALL
      SELECT 1 AS marker FROM friends_blocks
      WHERE deleted_at IS NULL
        AND blocker_id = ${targetId} AND blocked_id = ${viewerId}
    ) AS blocked_hits
  `;
}

function friendFact(low: string, high: string): SqlFragment {
  return sql`
    SELECT MIN(1) AS hit FROM friends_friendships
    WHERE user_low = ${low} AND user_high = ${high} AND deleted_at IS NULL
  `;
}

function commonFact(viewerId: string, targetId: string): SqlFragment {
  return sql`
    WITH viewer_friends AS (${friendshipIds(viewerId)}),
      target_friends AS (${friendshipIds(targetId)})
    SELECT MIN(1) AS hit
    FROM viewer_friends AS viewer_side
    INNER JOIN target_friends AS target_side
      ON target_side.fid = viewer_side.fid
  `;
}

function combinedFactsSql(viewerId: string, targetId: string): Sql<Row> {
  const [low, high] = pairOf(viewerId, targetId);
  return sql<Row>`
    WITH blocked_fact AS (${blockedFact(viewerId, targetId)}),
      friend_fact AS (${friendFact(low, high)}),
      common_fact AS (${commonFact(viewerId, targetId)})
    SELECT blocked_fact.hit AS is_blocked, friend_fact.hit AS is_friend,
      common_fact.hit AS has_friend_in_common, ${PRIVACY_COLUMNS}
    FROM (SELECT 1 AS anchor) AS anchor
    LEFT JOIN profile_privacy_settings AS ps
      ON ps.owner_id = ${targetId} AND ps.deleted_at IS NULL
    LEFT JOIN blocked_fact ON 1 = 1
    LEFT JOIN friend_fact ON 1 = 1
    LEFT JOIN common_fact ON 1 = 1
    ORDER BY ps.id ASC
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

const PERSON_SCOPE_CACHE_KEY = 'access';

type PersonScopeCacheEntry = {
  readonly version: number;
  readonly byPair: Map<string, Promise<PersonScope>>;
};

const personScopeCaches = new WeakMap<
  RequestReadScope,
  PersonScopeCacheEntry
>();

function personScopeBucketFor(
  scope: RequestReadScope,
  version: number
): Map<string, Promise<PersonScope>> {
  const existing = personScopeCaches.get(scope);
  if (existing?.version === version) {
    return existing.byPair;
  }
  const fresh: PersonScopeCacheEntry = { version, byPair: new Map() };
  personScopeCaches.set(scope, fresh);
  return fresh.byPair;
}

async function readSelfPrivacy(
  db: AccessReader,
  targetId: string
): Promise<Row> {
  const shared = requestReadSharing.getRows(
    db,
    PERSON_SCOPE_CACHE_KEY,
    `own_privacy_settings:${targetId}`
  );
  if (shared !== undefined) {
    const rows = await shared;
    if (rows.length <= DEFAULT_QUERY_LIMIT) {
      const active = rows.find(
        (row) => row['deleted_at'] === null || row['deleted_at'] === undefined
      );
      return active ?? {};
    }
  }
  const rows = await rowsOrEmpty(
    db,
    sql<Row>`
      SELECT ${PRIVACY_COLUMNS}
      FROM profile_privacy_settings AS ps
      WHERE ps.owner_id = ${targetId} AND ps.deleted_at IS NULL
      ORDER BY ps.id ASC
      LIMIT 1
    `
  );
  return rows[0] ?? {};
}

async function queryPersonScope(
  db: AccessReader,
  args: { readonly viewerId: string; readonly targetId: string }
): Promise<PersonScope> {
  if (args.viewerId === args.targetId) {
    const row = await readSelfPrivacy(db, args.targetId);
    return {
      relation: 'self',
      friendInCommon: false,
      ...privacyOf(row),
    };
  }
  const row = await readFacts(
    db,
    personFactsOf(args.viewerId, args.targetId),
    args.viewerId,
    args.targetId
  );
  return {
    relation: relationFrom(row, false),
    friendInCommon: flagOf(row['has_friend_in_common']),
    ...privacyOf(row),
  };
}

export function readPersonScope(
  db: AccessReader,
  args: { readonly viewerId: string; readonly targetId: string }
): Promise<PersonScope> {
  return new Promise<PersonScope>((resolve) => {
    const scope = getRequestReadScope(db);
    if (scope === undefined) {
      resolve(queryPersonScope(db, args));
      return;
    }
    const byPair = personScopeBucketFor(
      scope,
      requestReadVersion(scope, PERSON_SCOPE_CACHE_KEY)
    );
    const key = `${args.viewerId}\0${args.targetId}`;
    const cached = byPair.get(key);
    if (cached !== undefined) {
      resolve(cached);
      return;
    }
    const promise = queryPersonScope(db, args).catch((error: unknown) => {
      if (byPair.get(key) === promise) byPair.delete(key);
      throw error;
    });
    byPair.set(key, promise);
    resolve(promise);
  });
}

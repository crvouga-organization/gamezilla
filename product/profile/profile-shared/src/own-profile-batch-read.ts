import {
  getRequestReadScope,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import sql, { idents } from '@platform/sql-shared/sql';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@platform/sync-engine-shared/queries-types';

type Row = Record<string, unknown>;

const PROFILE_BUNDLE_QUERIES = [
  'ownProfile',
  'ownProfileDetails',
  'ownPrivacySettings',
] as const;

const BUNDLE_VERSION_KEY = 'profile_bundle';

function shouldBundleOwnProfile(db: object): boolean {
  const names = requestReadSharing.getBatchQueryNames(db);
  if (names === undefined) return false;
  let present = 0;
  for (const name of PROFILE_BUNDLE_QUERIES) {
    if (names.has(name)) present += 1;
  }
  return present >= 2;
}

const PROFILE_FIELDS = [
  'id',
  'created_at',
  'username',
  'username_norm',
  'avatar_config',
  'username_changed_at',
  'account_kind',
  'deleted_at',
] as const;
const DETAILS_FIELDS = [
  'id',
  'owner_id',
  'city',
  'region',
  'country',
  'timezone',
  'latitude_micros',
  'longitude_micros',
  'play_style',
  'move_confirmation',
  'show_badge',
  'profile_pet',
  'created_at',
  'updated_at',
  'deleted_at',
] as const;
const PRIVACY_FIELDS = [
  'id',
  'owner_id',
  'account_private',
  'profile_visibility',
  'location_visibility',
  'activity_visibility',
  'friends_visibility',
  'matches_visibility',
  'stats_visibility',
  'presence_visibility',
  'friend_requests_policy',
  'space_invites_policy',
  'discoverable_in_search',
  'discoverable_in_recommendations',
  'created_at',
  'updated_at',
  'deleted_at',
] as const;

const PROFILE_COLUMNS = idents(PROFILE_FIELDS);
const DETAILS_COLUMNS = idents(DETAILS_FIELDS);
const PRIVACY_COLUMNS = idents(PRIVACY_FIELDS);

function ownProfileBundleSql(actor: string) {
  return sql<Row>`
    WITH p AS (
      SELECT ${PROFILE_COLUMNS}
      FROM profile
      WHERE id = ${actor}
    ),
    d AS (
      SELECT ${DETAILS_COLUMNS}
      FROM profile_details
      WHERE owner_id = ${actor}
    ),
    ps AS (
      SELECT ${PRIVACY_COLUMNS}
      FROM profile_privacy_settings
      WHERE owner_id = ${actor}
    ),
    payload AS (
      SELECT 'profile' AS row_kind, id FROM p
      UNION ALL
      SELECT 'details', id FROM d
      UNION ALL
      SELECT 'privacy', id FROM ps
    )
    SELECT
      payload.row_kind,
      payload.id,
      COALESCE(p.created_at, d.created_at, ps.created_at) AS created_at,
      COALESCE(d.updated_at, ps.updated_at) AS updated_at,
      COALESCE(p.deleted_at, d.deleted_at, ps.deleted_at) AS deleted_at,
      COALESCE(d.owner_id, ps.owner_id) AS owner_id,
      p.username, p.username_norm, p.avatar_config, p.username_changed_at, p.account_kind,
      d.city, d.region, d.country, d.timezone, d.latitude_micros, d.longitude_micros, d.play_style,
      d.move_confirmation, d.show_badge, d.profile_pet,
      ps.account_private, ps.profile_visibility, ps.location_visibility,
      ps.activity_visibility, ps.friends_visibility, ps.matches_visibility,
      ps.stats_visibility, ps.presence_visibility, ps.friend_requests_policy,
      ps.space_invites_policy, ps.discoverable_in_search, ps.discoverable_in_recommendations
    FROM payload
    LEFT JOIN p ON payload.row_kind = 'profile' AND p.id = payload.id
    LEFT JOIN d ON payload.row_kind = 'details' AND d.id = payload.id
    LEFT JOIN ps ON payload.row_kind = 'privacy' AND ps.id = payload.id
    ORDER BY payload.row_kind, payload.id
  `;
}

function profileSlot(
  kind: string,
  version: string,
  prefix: string,
  columns: readonly string[]
) {
  function project(rows: readonly Row[]): Row[] {
    const result: Row[] = [];
    for (const row of rows) {
      if (row['row_kind'] !== kind) continue;
      const record: Row = {};
      for (const column of columns) record[column] = row[column];
      result.push(record);
    }
    return result;
  }
  return { version, prefix, project };
}

const profile = profileSlot(
  'profile',
  'profile',
  'own_profile',
  PROFILE_FIELDS
);
const details = profileSlot(
  'details',
  'profile_details',
  'own_profile_details',
  DETAILS_FIELDS
);
const privacy = profileSlot(
  'privacy',
  'access',
  'own_privacy_settings',
  PRIVACY_FIELDS
);

const slots = [profile, details, privacy];

function publishBundleSlots(
  db: QueryCtx['db'],
  actor: string,
  bundle: Promise<readonly Row[]>
): void {
  if (getRequestReadScope(db) === undefined) return;
  for (const { version, prefix, project } of slots) {
    void requestReadSharing
      .shareRows(db, version, `${prefix}:${actor}`, () =>
        bundle.then((rows) =>
          rows.length > DEFAULT_QUERY_LIMIT ? rows : project(rows)
        )
      )
      .catch(() => undefined);
  }
}

function reader(slot: ReturnType<typeof profileSlot>) {
  return async (
    ctx: QueryCtx,
    standalone: () => Promise<Row[]>
  ): Promise<readonly Row[]> => {
    const {
      db,
      env: { actorId: actor },
    } = ctx;
    if (shouldBundleOwnProfile(db)) {
      const bundle = requestReadSharing.shareRows(
        db,
        BUNDLE_VERSION_KEY,
        `${BUNDLE_VERSION_KEY}:${actor}`,
        () => db.query(ownProfileBundleSql(actor))
      );
      publishBundleSlots(db, actor, bundle);
      const rows = await bundle;
      if (rows.length <= DEFAULT_QUERY_LIMIT) return slot.project(rows);
    }
    return requestReadSharing.shareRows(
      db,
      slot.version,
      `${slot.prefix}:${actor}`,
      standalone
    );
  };
}

export const readOwnProfileRows = reader(profile);
export const readOwnProfileDetailsRows = reader(details);
export const readOwnPrivacySettingsRows = reader(privacy);

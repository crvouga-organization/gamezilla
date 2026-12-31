import {
  getRequestReadScope,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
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
const PROFILE_VERSION_KEY = 'profile';
const PROFILE_DETAILS_VERSION_KEY = 'profile_details';
const PRIVACY_VERSION_KEY = 'access';

function shouldBundleOwnProfile(db: object): boolean {
  const names = requestReadSharing.getBatchQueryNames(db);
  if (names === undefined) return false;
  let present = 0;
  for (const name of PROFILE_BUNDLE_QUERIES) {
    if (names.has(name)) present += 1;
  }
  return present >= 2;
}

function ownProfileBundleSql(actor: string) {
  return sql<Row>`
    WITH p AS (
      SELECT id, created_at, username, username_norm, avatar_config,
        username_changed_at, account_kind, deleted_at
      FROM profile
      WHERE id = ${actor}
    ),
    d AS (
      SELECT id, owner_id, city, region, country, timezone, latitude_micros,
        longitude_micros, play_style, show_badge, profile_theme, profile_pet, setup_presets, languages,
        created_at, updated_at, deleted_at
      FROM profile_details
      WHERE owner_id = ${actor}
    ),
    ps AS (
      SELECT id, owner_id, account_private, profile_visibility, location_visibility,
        activity_visibility, friends_visibility, matches_visibility,
        stats_visibility, presence_visibility, friend_requests_policy,
        space_invites_policy, discoverable_in_search,
        discoverable_in_recommendations, created_at, updated_at, deleted_at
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
      p.username, p.username_norm, p.username_changed_at, p.account_kind,
      COALESCE(p.avatar_config, d.languages) AS settings_json,
      d.city, d.region, d.country, d.timezone, d.latitude_micros, d.longitude_micros, d.play_style,
      d.show_badge, d.profile_theme, d.profile_pet, d.setup_presets,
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

type Column = string | { readonly name: string; readonly source: string };

function projectRows(kind: string, columns: readonly Column[]) {
  return (rows: readonly Row[]): Row[] => {
    const out: Row[] = [];
    for (const row of rows) {
      if (row['row_kind'] !== kind) continue;
      const selected: Row = {};
      for (const column of columns) {
        if (typeof column === 'string') selected[column] = row[column];
        else selected[column.name] = row[column.source];
      }
      out.push(selected);
    }
    return out;
  };
}

const projectProfileRows = projectRows('profile', [
  'id',
  'created_at',
  'username',
  'username_norm',
  { name: 'avatar_config', source: 'settings_json' },
  'username_changed_at',
  'account_kind',
  'deleted_at',
]);

const projectDetailsRows = projectRows('details', [
  'id',
  'owner_id',
  'city',
  'region',
  'country',
  'timezone',
  'latitude_micros',
  'longitude_micros',
  'play_style',
  'show_badge',
  'profile_theme',
  'profile_pet',
  'setup_presets',
  { name: 'languages', source: 'settings_json' },
  'created_at',
  'updated_at',
  'deleted_at',
]);

const projectPrivacyRows = projectRows('privacy', [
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
]);

function readOwnProfileBundle(
  db: QueryCtx['db'],
  actor: string
): Promise<readonly Row[]> {
  return requestReadSharing.shareRows(
    db,
    BUNDLE_VERSION_KEY,
    `${BUNDLE_VERSION_KEY}:${actor}`,
    () => db.query(ownProfileBundleSql(actor))
  );
}

function publishBundleSlots(
  db: QueryCtx['db'],
  actor: string,
  bundle: Promise<readonly Row[]>
): void {
  if (getRequestReadScope(db) === undefined) return;
  const register = (
    versionKey: string,
    slotPrefix: string,
    project: (rows: readonly Row[]) => Row[]
  ): void => {
    void requestReadSharing
      .shareRows(db, versionKey, `${slotPrefix}:${actor}`, () =>
        bundle.then((rows) =>
          rows.length > DEFAULT_QUERY_LIMIT ? rows : project(rows)
        )
      )
      .catch(() => undefined);
  };
  register(PROFILE_VERSION_KEY, 'own_profile', projectProfileRows);
  register(
    PROFILE_DETAILS_VERSION_KEY,
    'own_profile_details',
    projectDetailsRows
  );
  register(PRIVACY_VERSION_KEY, 'own_privacy_settings', projectPrivacyRows);
}

export async function readOwnProfileRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  const actor = ctx.env.actorId;
  if (shouldBundleOwnProfile(ctx.db)) {
    const bundle = readOwnProfileBundle(ctx.db, actor);
    publishBundleSlots(ctx.db, actor, bundle);
    const rows = await bundle;
    if (rows.length <= DEFAULT_QUERY_LIMIT) return projectProfileRows(rows);
  }
  return requestReadSharing.shareRows(
    ctx.db,
    PROFILE_VERSION_KEY,
    `own_profile:${actor}`,
    standalone
  );
}

export async function readOwnProfileDetailsRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  const actor = ctx.env.actorId;
  if (shouldBundleOwnProfile(ctx.db)) {
    const bundle = readOwnProfileBundle(ctx.db, actor);
    publishBundleSlots(ctx.db, actor, bundle);
    const rows = await bundle;
    if (rows.length <= DEFAULT_QUERY_LIMIT) return projectDetailsRows(rows);
  }
  return requestReadSharing.shareRows(
    ctx.db,
    PROFILE_DETAILS_VERSION_KEY,
    `own_profile_details:${actor}`,
    standalone
  );
}

export async function readOwnPrivacySettingsRows(
  ctx: QueryCtx,
  standalone: () => Promise<Row[]>
): Promise<readonly Row[]> {
  const actor = ctx.env.actorId;
  if (shouldBundleOwnProfile(ctx.db)) {
    const bundle = readOwnProfileBundle(ctx.db, actor);
    publishBundleSlots(ctx.db, actor, bundle);
    const rows = await bundle;
    if (rows.length <= DEFAULT_QUERY_LIMIT) return projectPrivacyRows(rows);
  }
  return requestReadSharing.shareRows(
    ctx.db,
    PRIVACY_VERSION_KEY,
    `own_privacy_settings:${actor}`,
    standalone
  );
}

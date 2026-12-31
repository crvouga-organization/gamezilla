import sql from '@platform/sql-shared/sql';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { RetryableQueryError } from '@platform/sync-engine-shared/define-query';
import { writtenText } from '@product/moderation-shared/user-written';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import {
  formatVisibleLocation,
  type PlayStyle,
  type SocialPrivacySettings,
} from '@product/profile-shared/social-types';
import {
  type SearchPeopleHit,
  searchPeople,
} from '@product/user-search-shared/search-people-query';
import { normalizeSearchQuery } from '@product/user-search-shared/search-query-text';
import {
  canCollapseQuery,
  collapseSearchSeparators,
  type SearchableUserFields,
  scoreUserSearchMatch,
  tokenizeSearchQuery,
  typoAnchorChunks,
} from '@product/user-search-shared/user-search-match';
import {
  USER_SEARCH_MAX_RESULTS,
  USER_SEARCH_RATE_LIMIT,
  USER_SEARCH_RATE_WINDOW_MS,
} from '@product/user-search-shared/user-search-types';
import {
  escapeLikePattern,
  usernamePrefixBounds,
} from '@product/user-search-shared/username-prefix';
import { privacyFromRow } from './social-privacy-db';

const MAX_QUERY_TOKENS = 6;
const DIRECT_MATCH_LIMIT = 50;
const SUBSTRING_MATCH_LIMIT = 100;
const FUZZY_MATCH_LIMIT = 150;
const DETAIL_COLUMN_LIMIT = 60;
export const LOOSE_MATCH_PEOPLE = 5_000;
const MIN_ID_PREFIX_LEN = 6;
const NO_MATCH_SENTINEL = '__search_no_match_sentinel_9f8e7d6c__';

type SearchStamp = { readonly at: number; readonly query: string };

const rateBuckets = new WeakMap<() => Date, Map<string, SearchStamp[]>>();

function isRateLimited(
  userId: string,
  query: string,
  now: () => Date
): boolean {
  const nowMs = now().getTime();
  const windowStart = nowMs - USER_SEARCH_RATE_WINDOW_MS;
  const key = normalizeSearchQuery(query);
  let byUser = rateBuckets.get(now);
  if (byUser === undefined) {
    byUser = new Map();
    rateBuckets.set(now, byUser);
  }
  const prior = byUser.get(userId) ?? [];
  const recent = prior.filter((stamp) => stamp.at > windowStart);
  if (recent.some((stamp) => stamp.query === key)) {
    byUser.set(userId, recent);
    return false;
  }
  if (recent.length >= USER_SEARCH_RATE_LIMIT) {
    byUser.set(userId, recent);
    return true;
  }
  recent.push({ at: nowMs, query: key });
  byUser.set(userId, recent);
  if (byUser.size > 1000) {
    for (const [k, stamps] of byUser) {
      if (stamps.every((stamp) => stamp.at <= windowStart)) {
        byUser.delete(k);
      }
    }
  }
  return false;
}

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;
}

function serializeAvatarConfig(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') return raw.length > 0 ? raw : null;
  return JSON.stringify(raw);
}

function asPlayStyle(raw: unknown): PlayStyle | null {
  if (
    raw === 'casual' ||
    raw === 'competitive' ||
    raw === 'social' ||
    raw === 'learner'
  ) {
    return raw;
  }
  return null;
}

function flagOf(value: unknown): boolean {
  return value === true || value === 1;
}

type SearchPatterns = {
  readonly rawTrimmed: string;
  readonly normalized: string;
  readonly tokens: readonly string[];
  readonly collapsedTerms: readonly string[];
  readonly fuzzyChunks: readonly string[];
};

function buildSearchPatterns(rawQuery: string): SearchPatterns {
  const rawTrimmed = rawQuery.trim();
  const normalized = normalizeSearchQuery(rawQuery);
  const tokens = tokenizeSearchQuery(rawQuery).slice(0, MAX_QUERY_TOKENS);
  const collapsedSet = new Set<string>();
  const chunkSet = new Set<string>();

  if (canCollapseQuery(normalized)) {
    collapsedSet.add(collapseSearchSeparators(normalized));
  }
  for (const chunk of typoAnchorChunks(normalized)) chunkSet.add(chunk);
  for (const token of tokens) {
    if (canCollapseQuery(token)) {
      collapsedSet.add(collapseSearchSeparators(token));
    }
    for (const chunk of typoAnchorChunks(token)) chunkSet.add(chunk);
  }
  return {
    rawTrimmed,
    normalized,
    tokens,
    collapsedTerms: [...collapsedSet].slice(0, MAX_QUERY_TOKENS),
    fuzzyChunks: [...chunkSet].slice(0, 6),
  };
}

function titleCase(term: string): string {
  const lower = term.toLowerCase();
  return lower.length > 0
    ? `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`
    : '';
}

function padTuple(
  items: readonly string[],
  size: number,
  fallback = NO_MATCH_SENTINEL
): readonly string[] {
  const out: string[] = [];
  for (let i = 0; i < size; i += 1) {
    out.push(items[i] ?? fallback);
  }
  return out;
}

function slot(items: readonly string[], index: number): string {
  return items[index] ?? NO_MATCH_SENTINEL;
}

function collectUsernameSubPatterns(
  patterns: SearchPatterns
): readonly string[] {
  const set = new Set<string>();
  const terms = [
    patterns.normalized,
    ...patterns.tokens,
    ...patterns.collapsedTerms,
  ];
  for (const term of terms) {
    set.add(`%${escapeLikePattern(term)}%`);
    if (term.length >= 4 && !term.includes('_')) {
      const half = Math.floor(term.length / 2);
      set.add(
        `%${escapeLikePattern(term.slice(0, half))}%${escapeLikePattern(term.slice(half))}%`
      );
    }
  }
  if (patterns.tokens.length >= 2) {
    set.add(`%${patterns.tokens.map((t) => escapeLikePattern(t)).join('%')}%`);
  }
  return padTuple([...set], 4);
}

function collectFuzzyPatterns(patterns: SearchPatterns): readonly string[] {
  const list = patterns.fuzzyChunks.map(
    (chunk) => `%${escapeLikePattern(chunk)}%`
  );
  return padTuple(list, 3);
}

function collectDetailTriple(patterns: SearchPatterns): readonly string[] {
  const set = new Set<string>();
  const orderedTokens = [...patterns.tokens].sort(
    (a, b) => b.length - a.length
  );
  const primary = orderedTokens[0] ?? patterns.normalized;
  const secondary = orderedTokens[1];
  set.add(`%${escapeLikePattern(titleCase(primary))}%`);
  if (secondary !== undefined) {
    set.add(`%${escapeLikePattern(titleCase(secondary))}%`);
  } else if (patterns.fuzzyChunks.length > 0) {
    const firstChunk = patterns.fuzzyChunks[0] ?? primary;
    set.add(`%${escapeLikePattern(titleCase(firstChunk))}%`);
  } else {
    set.add(`%${escapeLikePattern(primary.toUpperCase())}%`);
  }
  const tailChunk = patterns.fuzzyChunks.at(-1);
  if (tailChunk !== undefined) {
    set.add(`%${escapeLikePattern(tailChunk.toLowerCase())}%`);
  } else {
    set.add(`%${escapeLikePattern(primary.toLowerCase())}%`);
  }
  return padTuple([...set], 3);
}

function collectDetailPair(patterns: SearchPatterns): readonly string[] {
  const orderedTokens = [...patterns.tokens].sort(
    (a, b) => b.length - a.length
  );
  const primary = orderedTokens[0] ?? patterns.normalized;
  const tailChunk = patterns.fuzzyChunks.at(-1) ?? primary;
  return padTuple(
    [
      `%${escapeLikePattern(titleCase(primary))}%`,
      `%${escapeLikePattern(tailChunk.toLowerCase())}%`,
    ],
    2
  );
}

function collectStylePair(patterns: SearchPatterns): readonly string[] {
  const orderedTokens = [...patterns.tokens].sort(
    (a, b) => b.length - a.length
  );
  const primary = orderedTokens[0] ?? patterns.normalized;
  const fallback = orderedTokens[1] ?? patterns.fuzzyChunks[0] ?? primary;
  return padTuple(
    [
      `%${escapeLikePattern(primary.toLowerCase())}%`,
      `%${escapeLikePattern(fallback.toLowerCase())}%`,
    ],
    2
  );
}

function collectIdPrefixPattern(patterns: SearchPatterns): string {
  if (patterns.rawTrimmed.length < MIN_ID_PREFIX_LEN) {
    return NO_MATCH_SENTINEL;
  }
  return `${escapeLikePattern(patterns.rawTrimmed.toLowerCase())}%`;
}

function idRangeClause(patterns: SearchPatterns) {
  const range = usernamePrefixBounds(patterns.rawTrimmed);
  if (range === null) return sql`p.id = ${NO_MATCH_SENTINEL}`;
  if (range.upper === null) return sql`p.id >= ${range.lower}`;
  return sql`p.id >= ${range.lower} AND p.id < ${range.upper}`;
}

function prefixRangeClause(patterns: SearchPatterns) {
  const range = usernamePrefixBounds(patterns.normalized);
  if (range === null) return sql`1 = 1`;
  if (range.upper === null) return sql`p.username_norm >= ${range.lower}`;
  return sql`p.username_norm >= ${range.lower} AND p.username_norm < ${range.upper}`;
}

function profileCandidateCtes(viewerId: string, patterns: SearchPatterns) {
  const prefixLike = `${escapeLikePattern(patterns.normalized)}%`;
  const idPref = collectIdPrefixPattern(patterns);
  const sub = collectUsernameSubPatterns(patterns);
  const fuz = collectFuzzyPatterns(patterns);
  return sql`
    c_id_exact AS (
      SELECT p.id FROM profile AS p
      WHERE p.id = ${patterns.rawTrimmed} AND p.deleted_at IS NULL
      LIMIT 1
    ),
    c_id_prefix AS (
      SELECT p.id FROM profile AS p
      WHERE p.id <> ${viewerId} AND p.deleted_at IS NULL
        AND ${idRangeClause(patterns)}
        AND p.id LIKE ${idPref} ESCAPE '!'
      ORDER BY p.id ASC
      LIMIT 25
    ),
    c_user_prefix AS (
      SELECT p.id FROM profile AS p
      WHERE p.id <> ${viewerId} AND p.deleted_at IS NULL
        AND ${prefixRangeClause(patterns)}
        AND p.username_norm LIKE ${prefixLike} ESCAPE '!'
      ORDER BY p.username_norm ASC
      LIMIT ${DIRECT_MATCH_LIMIT}
    ),
    scanned_profiles AS (
      SELECT id, username_norm FROM profile
      WHERE id > '' AND deleted_at IS NULL
      ORDER BY id DESC
      LIMIT ${LOOSE_MATCH_PEOPLE}
    ),
    c_user_sub AS (
      SELECT p.id FROM scanned_profiles AS p
      WHERE p.id <> ${viewerId}
        AND (
          p.username_norm LIKE ${slot(sub, 0)} ESCAPE '!'
          OR p.username_norm LIKE ${slot(sub, 1)} ESCAPE '!'
          OR p.username_norm LIKE ${slot(sub, 2)} ESCAPE '!'
          OR p.username_norm LIKE ${slot(sub, 3)} ESCAPE '!'
        )
      ORDER BY p.id ASC
      LIMIT ${SUBSTRING_MATCH_LIMIT}
    ),
    c_user_fuzzy AS (
      SELECT p.id FROM scanned_profiles AS p
      WHERE p.id <> ${viewerId}
        AND (
          p.username_norm LIKE ${slot(fuz, 0)} ESCAPE '!'
          OR p.username_norm LIKE ${slot(fuz, 1)} ESCAPE '!'
          OR p.username_norm LIKE ${slot(fuz, 2)} ESCAPE '!'
        )
      ORDER BY p.id ASC
      LIMIT ${FUZZY_MATCH_LIMIT}
    )`;
}

function locationDetailCtes(
  viewerId: string,
  triple: readonly string[],
  pair: readonly string[]
) {
  return sql`
    scanned_details AS (
      SELECT owner_id, display_name, bio, city, region, country, play_style
      FROM profile_details
      WHERE owner_id > '' AND deleted_at IS NULL
      ORDER BY owner_id DESC
      LIMIT ${LOOSE_MATCH_PEOPLE}
    ),
    c_det_city AS (
      SELECT d.owner_id AS id FROM scanned_details AS d
      WHERE d.owner_id <> ${viewerId}
        AND (
          d.city LIKE ${slot(triple, 0)} ESCAPE '!'
          OR d.city LIKE ${slot(triple, 1)} ESCAPE '!'
          OR d.city LIKE ${slot(triple, 2)} ESCAPE '!'
        )
      ORDER BY d.owner_id ASC
      LIMIT ${DETAIL_COLUMN_LIMIT}
    ),
    c_det_region AS (
      SELECT d.owner_id AS id FROM scanned_details AS d
      WHERE d.owner_id <> ${viewerId}
        AND (
          d.region LIKE ${slot(pair, 0)} ESCAPE '!'
          OR d.region LIKE ${slot(pair, 1)} ESCAPE '!'
        )
      ORDER BY d.owner_id ASC
      LIMIT ${DETAIL_COLUMN_LIMIT}
    ),
    c_det_country AS (
      SELECT d.owner_id AS id FROM scanned_details AS d
      WHERE d.owner_id <> ${viewerId}
        AND (
          d.country LIKE ${slot(pair, 0)} ESCAPE '!'
          OR d.country LIKE ${slot(pair, 1)} ESCAPE '!'
        )
      ORDER BY d.owner_id ASC
      LIMIT ${DETAIL_COLUMN_LIMIT}
    )`;
}

function textDetailCtes(
  viewerId: string,
  triple: readonly string[],
  pair: readonly string[],
  sty: readonly string[]
) {
  return sql`
    c_det_name AS (
      SELECT d.owner_id AS id FROM scanned_details AS d
      WHERE d.owner_id <> ${viewerId}
        AND (
          d.display_name LIKE ${slot(triple, 0)} ESCAPE '!'
          OR d.display_name LIKE ${slot(triple, 1)} ESCAPE '!'
          OR d.display_name LIKE ${slot(triple, 2)} ESCAPE '!'
        )
      ORDER BY d.owner_id ASC
      LIMIT ${DETAIL_COLUMN_LIMIT}
    ),
    c_det_bio AS (
      SELECT d.owner_id AS id FROM scanned_details AS d
      WHERE d.owner_id <> ${viewerId}
        AND (
          d.bio LIKE ${slot(pair, 0)} ESCAPE '!'
          OR d.bio LIKE ${slot(pair, 1)} ESCAPE '!'
        )
      ORDER BY d.owner_id ASC
      LIMIT ${DETAIL_COLUMN_LIMIT}
    ),
    c_det_style AS (
      SELECT d.owner_id AS id FROM scanned_details AS d
      WHERE d.owner_id <> ${viewerId}
        AND (
          d.play_style LIKE ${slot(sty, 0)} ESCAPE '!'
          OR d.play_style LIKE ${slot(sty, 1)} ESCAPE '!'
        )
      ORDER BY d.owner_id ASC
      LIMIT ${DETAIL_COLUMN_LIMIT}
    )`;
}

function candidatesUnionCte() {
  return sql`
    candidates AS (
      SELECT id FROM c_id_exact
      UNION SELECT id FROM c_id_prefix
      UNION SELECT id FROM c_user_prefix
      UNION SELECT id FROM c_name_prefix
      UNION SELECT id FROM c_user_sub
      UNION SELECT id FROM c_user_fuzzy
      UNION SELECT id FROM c_det_name
      UNION SELECT id FROM c_det_city
      UNION SELECT id FROM c_det_region
      UNION SELECT id FROM c_det_country
      UNION SELECT id FROM c_det_bio
      UNION SELECT id FROM c_det_style
    )`;
}

function namePrefixClause(patterns: SearchPatterns) {
  const range = usernamePrefixBounds(patterns.normalized);
  if (range === null) return sql`d.display_name = ${NO_MATCH_SENTINEL}`;
  const lower = titleCase(range.lower);
  if (range.upper === null) return sql`d.display_name >= ${lower}`;
  return sql`d.display_name >= ${lower} AND d.display_name < ${titleCase(range.upper)}`;
}

function namePrefixCte(viewerId: string, patterns: SearchPatterns) {
  return sql`
    c_name_prefix AS (
      SELECT d.owner_id AS id FROM profile_details AS d
      WHERE d.owner_id <> ${viewerId} AND d.deleted_at IS NULL
        AND ${namePrefixClause(patterns)}
      ORDER BY d.display_name ASC, d.owner_id ASC
      LIMIT ${DIRECT_MATCH_LIMIT}
    )`;
}

function buildCandidatesSql(viewerId: string, patterns: SearchPatterns) {
  const triple = collectDetailTriple(patterns);
  const pair = collectDetailPair(patterns);
  const sty = collectStylePair(patterns);
  return sql`
    WITH
      ${profileCandidateCtes(viewerId, patterns)},
      ${namePrefixCte(viewerId, patterns)},
      ${locationDetailCtes(viewerId, triple, pair)},
      ${textDetailCtes(viewerId, triple, pair, sty)},
      ${candidatesUnionCte()}
    SELECT
      p.id, p.username, p.username_norm, p.avatar_config,
      d.display_name, d.bio, d.city, d.region, d.country, d.play_style,
      ps.account_private, ps.profile_visibility, ps.location_visibility,
      ps.discoverable_in_search,
      CASE WHEN COALESCE(ff_low.id, ff_high.id) IS NOT NULL THEN 1 ELSE 0 END AS is_friend,
      CASE WHEN my_block.id IS NOT NULL THEN 1 ELSE 0 END AS blocked_by_viewer
    FROM candidates AS c
    INNER JOIN profile AS p ON p.id = c.id
    LEFT JOIN profile_details AS d
      ON d.owner_id = p.id AND d.deleted_at IS NULL
    LEFT JOIN profile_privacy_settings AS ps
      ON ps.owner_id = p.id AND ps.deleted_at IS NULL
    LEFT JOIN friends_blocks AS their_block
      ON their_block.blocker_id = p.id
        AND their_block.blocked_id = ${viewerId}
        AND their_block.deleted_at IS NULL
    LEFT JOIN friends_blocks AS my_block
      ON my_block.blocker_id = ${viewerId}
        AND my_block.blocked_id = p.id
        AND my_block.deleted_at IS NULL
    LEFT JOIN friends_friendships AS ff_low
      ON ff_low.user_low = ${viewerId}
        AND ff_low.user_high = p.id
        AND ff_low.deleted_at IS NULL
    LEFT JOIN friends_friendships AS ff_high
      ON ff_high.user_low = p.id
        AND ff_high.user_high = ${viewerId}
        AND ff_high.deleted_at IS NULL
    WHERE p.deleted_at IS NULL
      AND p.username_norm > ''
      AND CASE
        WHEN my_block.id IS NOT NULL THEN TRUE
        ELSE their_block.id IS NULL
      END = TRUE
  `;
}

type ProjectedCandidate = {
  readonly userId: string;
  readonly username: string;
  readonly usernameNorm: string;
  readonly avatarConfig: string | null;
  readonly displayName: string | null;
  readonly locationLabel: string | null;
  readonly playStyle: PlayStyle | null;
  readonly searchable: SearchableUserFields;
};

type VisibleDetails = {
  readonly displayName: string | null;
  readonly bio: string | null;
  readonly city: string | null;
  readonly region: string | null;
  readonly country: string | null;
  readonly locationLabel: string | null;
  readonly playStyle: PlayStyle | null;
};

const HIDDEN_DETAILS: VisibleDetails = {
  displayName: null,
  bio: null,
  city: null,
  region: null,
  country: null,
  locationLabel: null,
  playStyle: null,
};

function canViewerSeeDetails(
  privacy: SocialPrivacySettings,
  isFriend: boolean,
  blockedByViewer: boolean
): boolean {
  if (blockedByViewer) return false;
  if (isFriend) return privacy.profileVisibility !== 'nobody';
  return !privacy.accountPrivate && privacy.profileVisibility === 'everyone';
}

function projectVisibleDetails(
  row: Record<string, unknown>,
  privacy: SocialPrivacySettings,
  canView: boolean
): VisibleDetails {
  if (!canView) return HIDDEN_DETAILS;
  const rawCity = strOrNull(row['city']);
  const rawRegion = strOrNull(row['region']);
  const rawCountry = strOrNull(row['country']);
  const vis = privacy.locationVisibility;
  const showRegion = vis === 'city' || vis === 'region';
  return {
    displayName: strOrNull(row['display_name']),
    bio: strOrNull(row['bio']),
    city: vis === 'city' ? rawCity : null,
    region: showRegion ? rawRegion : null,
    country: vis !== 'nobody' ? rawCountry : null,
    locationLabel: formatVisibleLocation(
      { city: rawCity, region: rawRegion, country: rawCountry },
      vis
    ),
    playStyle: asPlayStyle(row['play_style']),
  };
}

function projectVisibleCandidate(
  row: Record<string, unknown>,
  viewerId: string
): ProjectedCandidate | null {
  const userId = strOrNull(row['id']);
  const username = strOrNull(row['username']);
  const usernameNorm = strOrNull(row['username_norm']);
  if (
    userId === null ||
    userId === viewerId ||
    username === null ||
    usernameNorm === null
  ) {
    return null;
  }
  const isFriend = flagOf(row['is_friend']);
  const privacy = privacyFromRow(row);
  if (!isFriend && !privacy.discoverableInSearch) return null;
  const canView = canViewerSeeDetails(
    privacy,
    isFriend,
    flagOf(row['blocked_by_viewer'])
  );
  const details = projectVisibleDetails(row, privacy, canView);
  return {
    userId,
    username,
    usernameNorm,
    avatarConfig: serializeAvatarConfig(row['avatar_config']),
    displayName: details.displayName,
    locationLabel: details.locationLabel,
    playStyle: details.playStyle,
    searchable: { userId, username, ...details },
  };
}

function toSearchHit(candidate: ProjectedCandidate): SearchPeopleHit | null {
  const username = writtenText('username', candidate.username);
  if (username === null) return null;
  return {
    userId: candidate.userId,
    username,
    avatarConfig: candidate.avatarConfig,
    displayName: candidate.displayName,
    locationLabel: writtenText('placeName', candidate.locationLabel),
    playStyle: candidate.playStyle,
  };
}

function rankCandidates(
  rows: readonly Record<string, unknown>[],
  query: string,
  viewerId: string
): readonly SearchPeopleHit[] {
  const scored: {
    readonly score: number;
    readonly candidate: ProjectedCandidate;
  }[] = [];
  for (const row of rows) {
    const candidate = projectVisibleCandidate(row, viewerId);
    if (candidate === null) continue;
    const score = scoreUserSearchMatch(query, candidate.searchable);
    if (score === null) continue;
    scored.push({ score, candidate });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.candidate.usernameNorm.localeCompare(b.candidate.usernameNorm, 'en') ||
      a.candidate.userId.localeCompare(b.candidate.userId, 'en')
  );
  const hits: SearchPeopleHit[] = [];
  for (const entry of scored) {
    if (hits.length >= USER_SEARCH_MAX_RESULTS) break;
    const hit = toSearchHit(entry.candidate);
    if (hit !== null) hits.push(hit);
  }
  return hits;
}

export const searchPeopleRunner = implementQuery(searchPeople, {
  singleStatement: true,
  authorize: queryRequires(PERMISSION.peopleSearch),
  async run(ctx, { query }) {
    const viewerId = ctx.env.actorId;
    if (viewerId.length === 0) return { results: [] };
    const patterns = buildSearchPatterns(query);
    if (patterns.normalized.length === 0) return { results: [] };
    if (isRateLimited(viewerId, query, ctx.env.now)) {
      throw new RetryableQueryError(
        'people_search_rate_limited',
        USER_SEARCH_RATE_WINDOW_MS,
        'Too many searches. Wait a minute and try again.'
      );
    }
    const rows = await ctx.db.query(buildCandidatesSql(viewerId, patterns));
    return { results: rankCandidates(rows, query, viewerId) };
  },
});

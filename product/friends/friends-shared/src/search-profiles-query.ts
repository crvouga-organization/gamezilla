import sql from '@platform/sql-shared/sql';
import {
  defineQuery,
  RetryableQueryError,
} from '@platform/sync-engine-shared/define-query';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import {
  USER_SEARCH_MAX_RESULTS,
  USER_SEARCH_RATE_LIMIT,
  USER_SEARCH_RATE_WINDOW_MS,
} from '@product/user-search-shared/user-search-types';
import { usernamePrefix } from '@product/user-search-shared/username-prefix';
import * as z from 'zod';

const ALNUM_ORDER = '0123456789abcdefghijklmnopqrstuvwxyz';

function nextAlnumUpperBound(prefix: string): string | null {
  for (let i = prefix.length - 1; i >= 0; i -= 1) {
    const idx = ALNUM_ORDER.indexOf(prefix.charAt(i));
    if (idx >= 0 && idx < ALNUM_ORDER.length - 1) {
      return `${prefix.slice(0, i)}${ALNUM_ORDER.charAt(idx + 1)}`;
    }
  }
  return null;
}

function usernamePrefixRange(
  query: string
): { readonly lower: string; readonly upper: string | null } | null {
  const match = /^[0-9a-z]+/.exec(query.trim().toLowerCase());
  if (match === null) return null;
  const lower = match[0];
  return { lower, upper: nextAlnumUpperBound(lower) };
}

type SearchStamp = { readonly at: number; readonly query: string };

const rateBuckets = new WeakMap<() => Date, Map<string, SearchStamp[]>>();

function isRateLimited(
  userId: string,
  query: string,
  now: () => Date
): boolean {
  const nowMs = now().getTime();
  const windowStart = nowMs - USER_SEARCH_RATE_WINDOW_MS;
  const key = query.trim().toLowerCase();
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

export const searchProfiles = defineQuery({
  hydrates: ['profile'],
  name: 'searchProfiles',
  params: z.object({
    query: z.string().min(1).max(64),
  }),
  sampleParams: { query: 'a' },
  limit: USER_SEARCH_MAX_RESULTS,
  entryChannel: false,
  authorize: queryRequires(PERMISSION.peopleSearch),
  async run(ctx, { query }) {
    const viewerId = ctx.env.actorId;
    if (viewerId.length === 0) {
      return { profile: [] };
    }
    if (isRateLimited(viewerId, query, ctx.env.now)) {
      throw new RetryableQueryError(
        'people_search_rate_limited',
        USER_SEARCH_RATE_WINDOW_MS,
        'Too many searches. Wait a minute and try again.'
      );
    }
    const likeQuery = usernamePrefix(query);
    const range = usernamePrefixRange(query);
    const rangePredicate =
      range === null
        ? sql`1 = 1`
        : range.upper === null
          ? sql`p.username_norm >= ${range.lower}`
          : sql`p.username_norm >= ${range.lower} AND p.username_norm < ${range.upper}`;
    const rows = await ctx.db.query(sql`
      SELECT
        p.id, p.created_at, p.username, p.avatar_config,
        p.username_changed_at, p.username_norm, p.account_kind, p.deleted_at
      FROM profile AS p
      LEFT JOIN friends_blocks AS their_block
        ON their_block.blocker_id = p.id
          AND their_block.blocked_id = ${viewerId}
          AND their_block.deleted_at IS NULL
      LEFT JOIN friends_blocks AS my_block
        ON my_block.blocker_id = ${viewerId}
          AND my_block.blocked_id = p.id
          AND my_block.deleted_at IS NULL
      LEFT JOIN profile_privacy_settings AS ps
        ON ps.owner_id = p.id
          AND ps.deleted_at IS NULL
      LEFT JOIN friends_friendships AS ff_low
        ON ff_low.user_low = ${viewerId}
          AND ff_low.user_high = p.id
          AND ff_low.deleted_at IS NULL
      LEFT JOIN friends_friendships AS ff_high
        ON ff_high.user_low = p.id
          AND ff_high.user_high = ${viewerId}
          AND ff_high.deleted_at IS NULL
      WHERE p.id <> ${viewerId}
        AND p.username_norm <> ''
        AND ${rangePredicate}
        AND p.username_norm LIKE ${likeQuery} ESCAPE '!'
        AND CASE
          WHEN my_block.id IS NOT NULL THEN TRUE
          ELSE their_block.id IS NULL
        END = TRUE
        AND CASE
          WHEN COALESCE(ff_low.id, ff_high.id) IS NOT NULL THEN TRUE
          ELSE COALESCE(ps.discoverable_in_search, TRUE)
        END = TRUE
      ORDER BY p.username_norm ASC
    `);
    return { profile: rows };
  },
});

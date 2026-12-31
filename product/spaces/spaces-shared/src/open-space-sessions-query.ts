import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { ResultQueryInput } from '@platform/sync-engine-shared/result-query';

export const openSpaceSessions = defineQuery({
  hydrates: ['spaces_open_sessions'],
  name: 'openSpaceSessions',
  changesWith: 'owner',
  heldByNewOwner: true,
  limit: 20,
  async run(ctx) {
    const rows = await ctx.db.query(sql`
      SELECT id, space_id, device_id, opened_at, join_announced, participation_revision, deleted_at
      FROM spaces_open_sessions
      WHERE device_id = ${ctx.env.deviceId}
      ORDER BY id
`);
    return { spaces_open_sessions: rows };
  },
});

export const ONLINE_SPACE_HOSTS_LIMIT = 200;

const ONLINE_SPACE_HOSTS_REFRESH_MS = 5_000;

export type OnlineSpaceHostsResult = { spaceIds: string[] };

function isSpaceIdList(
  value: unknown,
  least: number
): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.length >= least &&
    value.length <= ONLINE_SPACE_HOSTS_LIMIT &&
    [...value].every((id) => typeof id === 'string' && id.length > 0)
  );
}

function readSpaceIds(value: unknown, least: number): readonly string[] | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return null;
  const spaceIds: unknown = Reflect.get(value, 'spaceIds');
  return isSpaceIdList(spaceIds, least) ? spaceIds : null;
}

type OnlineSpaceHostsSchema = ResultQueryInput<
  'onlineSpaceHosts',
  OnlineSpaceHostsResult,
  OnlineSpaceHostsResult
>['result'];

function spaceIdsFrom(least: 0 | 1): OnlineSpaceHostsSchema {
  return {
    '~standard': {
      version: 1,
      vendor: 'spaces',
      validate(value) {
        const spaceIds = readSpaceIds(value, least);
        if (spaceIds !== null) return { value: { spaceIds: [...spaceIds] } };
        return {
          issues: [
            {
              message: `Expected ${least} to ${ONLINE_SPACE_HOSTS_LIMIT} space ids, none of them empty`,
              path: ['spaceIds'],
            },
          ],
        };
      },
    },
  };
}

export const onlineSpaceHosts = defineQuery({
  name: 'onlineSpaceHosts',
  params: spaceIdsFrom(1),
  sampleParams: {
    spaceIds: ['00000000-0000-4000-8000-000000000001'],
  },
  staleAfterMs: ONLINE_SPACE_HOSTS_REFRESH_MS,
  entryChannel: false,
  result: spaceIdsFrom(0),
});

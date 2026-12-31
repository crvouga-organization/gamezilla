import type { Sql, SqlFragment } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import { useDeviceId } from '@product/auth-client/use-device-id';
import { shouldEnterOwnLiveSpace } from '@product/spaces-shared/reopen-lost-host-session';
import type { SpacePresence } from '@product/spaces-shared/resolve-space-presence';
import {
  isViewerSpaceHost,
  resolveSpacePresence,
} from '@product/spaces-shared/resolve-space-presence';
import { type Accessor, createMemo } from 'solid-js';

type PresenceRow = {
  readonly host_member_id: string | null;
  readonly host_account_id: string | null;
  readonly stopped_at: string | null;
  readonly deleted_at: string | null;
  readonly is_open: number | null;
  readonly is_member: number | null;
};

function joinAnswered(deviceId: string): SqlFragment {
  return sql`
    COALESCE((
      SELECT CASE
        WHEN m.deleted_at IS NULL OR r.acknowledged = ${0} THEN 0
        ELSE 1
      END
      FROM sync_engine_mutations AS m
      LEFT JOIN sync_engine_write_rejections AS r
        ON r.mutation_id = m.id AND r.client_id = m.client_id
        AND r.deleted_at IS NULL
      WHERE m.client_id = ${deviceId} AND m.name = ${'joinSpace'}
        AND json_extract(m.args, ${'$.spaceId'}) = s.id
      ORDER BY m.seq DESC, m.id DESC
      LIMIT 1
    ), 1) = 1
  `;
}

function presenceSql(
  spaceId: string,
  enabled: boolean,
  deviceId: string,
  memberId: string
): Sql<PresenceRow> {
  if (!enabled) {
    return sql<PresenceRow>`
      SELECT
        CAST(NULL AS TEXT) AS host_member_id,
        CAST(NULL AS TEXT) AS host_account_id,
        CAST(NULL AS TEXT) AS stopped_at,
        CAST(NULL AS TEXT) AS deleted_at,
        CAST(NULL AS INTEGER) AS is_open,
        CAST(NULL AS INTEGER) AS is_member
      WHERE false
    `;
  }
  return sql<PresenceRow>`
    SELECT
      s.host_member_id,
      s.host_account_id,
      COALESCE(s.stopped_at, s.ended_at) AS stopped_at,
      s.deleted_at,
      CASE
        WHEN o.space_id IS NOT NULL AND (
          s.host_member_id = ${memberId}
          OR s.host_account_id = ${memberId}
          OR ${joinAnswered(deviceId)}
        )
        THEN 1
        ELSE 0
      END AS is_open,
      CASE
        WHEN s.host_member_id = ${memberId}
          OR s.host_account_id = ${memberId}
          OR u.space_id IS NOT NULL
        THEN 1
        ELSE 0
      END AS is_member
    FROM spaces AS s
    LEFT JOIN spaces_users AS u
      ON u.space_id = s.id AND u.user_id = ${memberId}
      AND u.deleted_at IS NULL AND u.joined = ${true}
    LEFT JOIN spaces_open_sessions AS o
      ON o.space_id = s.id
      AND o.deleted_at IS NULL
      AND o.device_id = ${deviceId}
      AND o.participation_revision = u.participation_revision
    WHERE s.id = ${spaceId}
  `;
}

export function useSpacePresenceState(spaceId: string | Accessor<string>) {
  const memberId = useMyId();
  const deviceId = useDeviceId();
  const { paintReady } = useSyncEngine();
  const resolveId = (): string =>
    typeof spaceId === 'string' ? spaceId : spaceId();
  const spaceEnabled = createMemo(() => paintReady() && resolveId().length > 0);
  const query = createQuery(() =>
    presenceSql(resolveId(), spaceEnabled(), deviceId(), memberId())
  );
  const row = createMemo(() => query.rows()[0] ?? null);
  const presence = createMemo<SpacePresence>(() => {
    if (!paintReady()) {
      return { status: 'loading' };
    }
    const current = row();
    return resolveSpacePresence({
      spaceEnabled: resolveId().length > 0,
      spaceLoading: query.isLoading(),
      spaceRow:
        current === null
          ? null
          : {
              host_member_id: current.host_member_id,
              host_account_id: current.host_account_id,
              stopped_at: current.stopped_at,
            },
      isOpenLocally: current?.is_open === 1,
      isMember: current?.is_member === 1,
      myId: memberId(),
    });
  });
  const hostCanReopen = () => {
    const space = row();
    return (
      space?.deleted_at === null &&
      shouldEnterOwnLiveSpace({
        isHost: isViewerSpaceHost(space, memberId()),
        spaceStopped: space.stopped_at !== null,
      })
    );
  };
  return { presence, hostCanReopen };
}

export function useSpacePresence(
  spaceId: string | Accessor<string>
): Accessor<SpacePresence> {
  return useSpacePresenceState(spaceId).presence;
}

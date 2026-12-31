import { createSteadyEffect } from '@platform/clock-client/steady';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { useHostingInvite } from '@product/app-module-client/hosting-invite-slot';
import { useMyId } from '@product/auth-client/use-current-user';
import { useLimitRead } from '@product/permissions-client/use-can';
import { LIMIT } from '@product/permissions-shared/permission-catalog';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';
import { hostingOverLimit } from './hosting-over-limit';
import { SpaceProbe } from './space-probe';
import { spaceDetailHref } from './space-routes';

type IdRow = { readonly id: string };
type ArgsRow = { readonly args: string };

function routeSpaceId(path: string): string | null {
  const match = /^\/space\/([^/?#]+)/.exec(path);
  return match?.[1] ?? null;
}

function spaceIdFromArgs(args: string): string | null {
  try {
    const parsed: unknown = JSON.parse(args);
    if (typeof parsed !== 'object' || parsed === null || !('spaceId' in parsed))
      return null;
    const id = parsed.spaceId;
    return typeof id === 'string' && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

function idsOf(rows: readonly IdRow[]): ReadonlySet<string> {
  return new Set(rows.map((row) => row.id));
}

type Read<T> = {
  readonly value: Accessor<T>;
  readonly isLoading: Accessor<boolean>;
};

function useLiveHostedIds(): Read<readonly string[]> {
  const myId = useMyId();
  const query = createQuery(
    () => sql<IdRow>`
    SELECT id FROM spaces
    WHERE (stopped_at IS NULL AND ended_at IS NULL)
      AND deleted_at IS NULL
      AND (host_member_id = ${myId()} OR host_account_id = ${myId()})
    ORDER BY created_at ASC
  `
  );
  return {
    value: createMemo(() => query.rows().map((row) => row.id)),
    isLoading: query.isLoading,
  };
}

function useRejectedCreateIds(): Read<ReadonlySet<string>> {
  const query = createQuery(
    () => sql<ArgsRow>`
    SELECT m.args AS args
    FROM sync_engine_write_rejections AS r
    INNER JOIN sync_engine_mutations AS m ON m.id = r.mutation_id
    WHERE r.deleted_at IS NULL
      AND r.code = ${'limit_reached'}
      AND m.name IN (${'startSpace'}, ${'createSpace'})
  `
  );
  const value = createMemo(() => {
    const ids = new Set<string>();
    for (const row of query.rows()) {
      const id = spaceIdFromArgs(row.args);
      if (id !== null) ids.add(id);
    }
    return ids;
  });
  return { value, isLoading: query.isLoading };
}

function useFlaggedHosted(): Read<boolean> {
  const myId = useMyId();
  const query = createQuery(
    () => sql<IdRow>`
    SELECT id FROM spaces
    WHERE hosting_limit_reached = ${true}
      AND (stopped_at IS NULL AND ended_at IS NULL)
      AND deleted_at IS NULL
      AND (host_member_id = ${myId()} OR host_account_id = ${myId()})
    ORDER BY id ASC
    LIMIT 1
  `
  );
  return {
    value: createMemo(() => query.rows().length > 0),
    isLoading: query.isLoading,
  };
}

function useStoppedHostedIds(): Read<ReadonlySet<string>> {
  const myId = useMyId();
  const query = createQuery(
    () => sql<IdRow>`
    SELECT id FROM spaces
    WHERE (stopped_at IS NOT NULL OR ended_at IS NOT NULL)
      AND (host_member_id = ${myId()} OR host_account_id = ${myId()})
  `
  );
  return {
    value: createMemo(() => idsOf(query.rows())),
    isLoading: query.isLoading,
  };
}

/**
 * The device whose later space was the one too many follows the earlier
 * space and sees the configured hosting limit.
 */
export function MeetHostedSpaces(): JSX.Element {
  const path = usePathname();
  const router = useRouter();
  const live = useLiveHostedIds();
  const rejected = useRejectedCreateIds();
  const stopped = useStoppedHostedIds();
  const flagged = useFlaggedHosted();
  const invited = useHostingInvite();
  const settled = createMemo(
    () =>
      !live.isLoading() &&
      !rejected.isLoading() &&
      !stopped.isLoading() &&
      !flagged.isLoading()
  );
  const over = createMemo(
    () =>
      settled() &&
      hostingOverLimit({
        live: live.value(),
        flagged: flagged.value(),
        rejected: rejected.value(),
        stopped: stopped.value(),
        invited: invited.decision() !== null,
      })
  );
  const limit = useLimitRead(LIMIT.hostedSpaces, () => (over() ? 1 : 0));
  createSteadyEffect(
    () => (over() && !limit.isLoading() ? limit.decision() : null),
    (answer) => {
      if (answer !== null && !answer.allowed) invited.note(answer);
    }
  );

  createSteadyEffect(
    () => {
      const current = routeSpaceId(path());
      const earliest = live.value()[0];
      if (
        !settled() ||
        current === null ||
        earliest === undefined ||
        current === earliest
      )
        return null;
      const refused = rejected.value().has(current);
      const collapsed = flagged.value() && stopped.value().has(current);
      return refused || collapsed ? earliest : null;
    },
    (earliest) => {
      if (earliest !== null) router.replace(spaceDetailHref(earliest));
    }
  );

  return (
    <SpaceProbe testId={Handles.spacesHostingLive} known={settled()}>
      {live.value().join(' ')}
    </SpaceProbe>
  );
}

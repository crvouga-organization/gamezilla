import { deferredModule } from '@platform/async-client/deferred-component';
import type { Decision } from '@platform/policy-shared/decision';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useUnheardRefusals } from '@platform/sync-engine-client/use-unheard-refusals';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  useLocalSearchParams,
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { useMyId } from '@product/auth-client/use-current-user';
import { useLimitRead } from '@product/permissions-client/use-can';
import { LIMIT } from '@product/permissions-shared/permission-catalog';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { type Accessor, createEffect } from 'solid-js';

import { SpaceProbe } from './space-probe';
import {
  openSpaceDetail,
  SPACE_GAME_PARAM,
  useSpaceRouteId,
} from './space-routes';
import { takeUnattempted } from './take-unattempted';
import { useHostedSpaceCount } from './use-hosted-space-count';

const STOP_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/stop-space-mutation')
);

const ACTIVE_GAME_PATH = /^\/(?:play|games?|match(?:es)?|daily-game)(?:\/|$)/;

export function isActiveGameRoute(
  pathname: string,
  gameParam?: string | string[] | undefined
): boolean {
  if (ACTIVE_GAME_PATH.test(pathname)) return true;
  if (typeof gameParam === 'string') return gameParam.length > 0;
  if (Array.isArray(gameParam)) {
    return gameParam.some((entry) => entry.length > 0);
  }
  return false;
}

type HostedRow = {
  readonly id: string;
  readonly host_id: string | null;
  readonly awaits_server: number | boolean;
};

function spacesFromAnotherDevice(
  rows: readonly HostedRow[]
): readonly string[] {
  const keep = rows[0];
  if (keep === undefined) return [];
  return rows
    .filter((row) => row.id !== keep.id && row.host_id !== keep.host_id)
    .map((row) => row.id);
}

function useHostedSpaceIds(): {
  readonly ids: Accessor<readonly string[]>;
  readonly rows: Accessor<readonly HostedRow[]>;
  readonly isUndecided: Accessor<boolean>;
} {
  const myId = useMyId();
  const query = createQuery(
    () =>
      sql<HostedRow>`
      SELECT s.id, s.host_id, unproven.id IS NOT NULL AS awaits_server
      FROM spaces AS s
      LEFT JOIN sync_engine_optimistic_peer_rows AS unproven
        ON unproven.table_name = ${'spaces'}
        AND unproven.row_id = s.id
        AND unproven.deleted_at IS NULL
      WHERE (s.stopped_at IS NULL AND s.ended_at IS NULL)
        AND s.deleted_at IS NULL
        AND (s.host_member_id = ${myId()} OR s.host_account_id = ${myId()})
      ORDER BY s.created_at ASC
    `
  );
  return {
    ids: () => query.rows().map((row) => row.id),
    rows: query.rows,
    isUndecided: () =>
      query.isLoading() ||
      query.rows().some((row) => Boolean(row.awaits_server)),
  };
}

async function collapseExtraSpaces(args: {
  readonly drop: readonly string[];
  readonly keep: string;
  readonly decision: Decision;
  readonly note: (decision: Decision) => void;
  readonly mutate: (spaceId: string) => Promise<unknown>;
  readonly routeId: string;
  readonly openKept: (spaceId: string) => void;
}): Promise<void> {
  args.note(args.decision);
  for (const spaceId of args.drop) await args.mutate(spaceId);
  if (args.drop.includes(args.routeId)) args.openKept(args.keep);
}

function useAcknowledgeCollapseRefusals(
  collapseMutationIds: Set<string>
): void {
  const unheard = useUnheardRefusals();
  createEffect(
    () =>
      unheard
        .refusals()
        .filter((refusal) => collapseMutationIds.has(refusal.mutationId)),
    (refused) => {
      for (const refusal of refused) {
        collapseMutationIds.delete(refusal.mutationId);
        void unheard.acknowledge(refusal);
      }
    }
  );
}

function useIsActiveGameRoute(): Accessor<boolean> {
  const pathname = usePathname();
  const searchParams = useLocalSearchParams<{
    game?: string | undefined;
  }>();
  return () => isActiveGameRoute(pathname(), searchParams()[SPACE_GAME_PARAM]);
}

function useStopSpaceMutation(collapseMutationIds: Set<string>) {
  const mutationClient = useMutationClient();
  return async (spaceId: string) => {
    const { stopSpaceMutation } = await STOP_SPACE_MUTATION.load();
    const result = await mutationClient.mutate(stopSpaceMutation, { spaceId });
    if (result.ok) collapseMutationIds.add(result.mutationId);
    return result;
  };
}

export function HostingCollapse(props: {
  readonly note: (decision: Decision) => void;
}): JSX.Element {
  const engine = useSyncEngine();
  const hosted = useHostedSpaceCount();
  const spaces = useHostedSpaceIds();
  const limit = useLimitRead(LIMIT.hostedSpaces, () =>
    Math.max(0, hosted.count() - 1)
  );
  const router = useRouter();
  const inActiveGame = useIsActiveGameRoute();
  const routeId = useSpaceRouteId();
  const collapsing: { current: boolean } = { current: false };
  const attempted = new Set<string>();
  const collapseMutationIds = new Set<string>();
  const stopSpace = useStopSpaceMutation(collapseMutationIds);

  useAcknowledgeCollapseRefusals(collapseMutationIds);

  createEffect(
    () => {
      const ids = spaces.ids();
      if (
        inActiveGame() ||
        !reachesServer(engine.status()) ||
        hosted.isLoading() ||
        spaces.isUndecided() ||
        limit.isLoading()
      )
        return null;
      const decision = limit.decision();
      if (decision.allowed || ids.length < 2) return null;
      const keep = ids[0];
      const drop = spacesFromAnotherDevice(spaces.rows()).filter(
        (id) => !attempted.has(id)
      );
      if (keep === undefined || drop.length === 0) return null;
      return { keep, drop, decision, note: props.note, routeId: routeId() };
    },
    (plan) => {
      if (plan === null || collapsing.current) return;
      collapsing.current = true;
      void collapseExtraSpaces({
        ...plan,
        drop: takeUnattempted(attempted, plan.drop),
        mutate: stopSpace,
        openKept: (spaceId) => openSpaceDetail(router, spaceId),
      }).finally(() => {
        collapsing.current = false;
      });
    }
  );

  return (
    <SpaceProbe testId={Handles.spacesHostedProbe}>
      {spaces.ids().join('\n')}
    </SpaceProbe>
  );
}

import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { useLimitRead } from '@libs/permissions-client-ts/use-can';
import { LIMIT } from '@libs/permissions-shared-ts/permission-catalog';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useUnheardRefusals } from '@pkgs/sync-engine-client-ts/use-unheard-refusals';
import {
  useLocalSearchParams,
  usePathname,
  useRouter,
} from '@pkgs/ui-semantic-client-ts/semantic-navigation';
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
  () => import('@libs/spaces-shared-ts/stop-space-mutation')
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

type HostedRow = { readonly id: string; readonly host_id: string | null };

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
  readonly isLoading: Accessor<boolean>;
} {
  const myId = useMyId();
  const query = createQuery(
    () =>
      sql<HostedRow>`
      SELECT id, host_id FROM spaces
      WHERE (stopped_at IS NULL AND ended_at IS NULL)
        AND deleted_at IS NULL
        AND (host_member_id = ${myId()} OR host_account_id = ${myId()})
      ORDER BY created_at ASC
    `
  );
  return {
    ids: () => query.rows().map((row) => row.id),
    rows: query.rows,
    isLoading: query.isLoading,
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
        !engine.status().online ||
        hosted.isLoading() ||
        spaces.isLoading() ||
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

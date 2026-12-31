import { createSteadyEffect } from '@platform/clock-client/steady';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  type QueryRegion,
  queryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import {
  ONLINE_SPACE_HOSTS_LIMIT,
  type OnlineSpaceHostsResult,
  onlineSpaceHosts,
} from '@product/spaces-shared/open-space-sessions-query';
import { type Accessor, createMemo, createSignal } from 'solid-js';

export type OnlineSpaceIdsRead = {
  readonly onlineIds: Accessor<ReadonlySet<string>>;
  readonly isLoading: Accessor<boolean>;
};

const EMPTY_SET: ReadonlySet<string> = new Set();

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function spacesToAskAbout(candidates: readonly string[]): string[] {
  return [...new Set(candidates.filter((id) => id.length > 0))]
    .slice(0, ONLINE_SPACE_HOSTS_LIMIT)
    .sort();
}

function isRegionPending(
  current: QueryRegion<OnlineSpaceHostsResult> | null
): boolean {
  if (current === null) return false;
  return (
    current.kind === 'reading' ||
    (current.kind === 'not_downloaded' && current.sync === 'downloading')
  );
}

function resolveOnlineIds(args: {
  readonly ids: readonly string[];
  readonly online: boolean;
  readonly current: QueryRegion<OnlineSpaceHostsResult> | null;
  readonly pending: boolean;
  readonly settled: boolean;
  readonly previous: ReadonlySet<string>;
}): ReadonlySet<string> {
  if (args.ids.length === 0 || !args.online || args.current === null)
    return EMPTY_SET;
  if (args.current.kind === 'ready')
    return new Set(args.current.values.spaceIds);
  if (!args.pending || !args.settled) return EMPTY_SET;
  const kept = new Set<string>();
  for (const id of args.ids) {
    if (args.previous.has(id)) kept.add(id);
  }
  return kept;
}

export function useOnlineSpaceIds(
  candidateIds: Accessor<readonly string[]>,
  sourcesLoading: Accessor<boolean>
): OnlineSpaceIdsRead {
  const engine = useSyncEngine();
  const normalizedIds = createMemo(() => spacesToAskAbout(candidateIds()), {
    equals: sameList,
  });
  const hasCandidates = createMemo(() => normalizedIds().length > 0);
  const queryAccessor = createMemo(() =>
    hasCandidates()
      ? createQuery(onlineSpaceHosts, () => ({ spaceIds: normalizedIds() }))
      : null
  );
  const region = createMemo(() => {
    const query = queryAccessor();
    return query === null ? null : queryRegion(query(), (val) => val);
  });
  const pendingNow = createMemo(() => isRegionPending(region()));
  const [settled, setSettled] = createSignal(false);
  const [lastKnown, setLastKnown] =
    createSignal<ReadonlySet<string>>(EMPTY_SET);

  createSteadyEffect(
    () => ({
      current: region(),
      pending: pendingNow(),
      sources: sourcesLoading(),
    }),
    ({ current, pending, sources }) => {
      if (current?.kind === 'ready') {
        if (!sources) setSettled(true);
        setLastKnown(new Set(current.values.spaceIds));
        return;
      }
      if (!pending) {
        if (!sources) setSettled(true);
        setLastKnown(EMPTY_SET);
      }
    }
  );

  const onlineIds = createMemo(() =>
    resolveOnlineIds({
      ids: normalizedIds(),
      online: engine.status().online,
      current: region(),
      pending: pendingNow(),
      settled: settled(),
      previous: lastKnown(),
    })
  );

  return {
    onlineIds,
    isLoading: createMemo(() => pendingNow() && !settled()),
  };
}

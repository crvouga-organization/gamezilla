import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import type { WatchedList } from './list-checks';
import { noteUnconfirmedRows } from './optimistic-peer-rows';
import type {
  ActiveSubscription,
  PendingSweep,
  QuerySubscriptionSpec,
  SubscriptionRuntimeOptions,
} from './subscription-pending';
import { resetSweepEntry } from './subscription-pending';
import type { SweepEntry } from './subscription-runtime-sweep';

type Entries = ReadonlyMap<string, SweepEntry>;

export function sweepEntries(
  entries: Entries,
  scopes?: ReadonlySet<string>
): SweepEntry[] {
  const active: SweepEntry[] = [];
  for (const entry of entries.values()) {
    if (entry.stopped || entry.refs === 0) continue;
    if (!scopes || scopes.has(entry.scope)) active.push(entry);
  }
  return active;
}

export function sweepTargets(
  entries: Entries,
  pending: PendingSweep
): SweepEntry[] {
  if (pending === 'all') return sweepEntries(entries);
  if (pending.size === 1) {
    const [scope] = pending;
    const entry = scope === undefined ? undefined : entries.get(scope);
    return entry && !entry.stopped && entry.refs > 0 ? [entry] : [];
  }
  return sweepEntries(entries, pending);
}

export function wantedAgain(
  entries: Entries,
  asked: readonly SweepEntry[]
): readonly string[] {
  return asked
    .filter((entry) => (entries.get(entry.scope) ?? entry) !== entry)
    .map(({ scope }) => scope);
}

export function activeSubscriptions(
  entries: Entries
): readonly ActiveSubscription[] {
  return [...entries.values()].map((entry) => ({
    scope: entry.scope,
    name: entry.spec.name,
    params: entry.spec.params,
  }));
}

export function watch(
  entry: SweepEntry,
  spec: QuerySubscriptionSpec,
  demand: Pick<ServerDemand, 'isNeeded'>
): () => void {
  if (spec.settleOnNetworkError === true) return () => undefined;
  entry.watchers += 1;
  if (!demand.isNeeded()) resetSweepEntry(entry);
  return () => {
    entry.watchers -= 1;
  };
}

function isUnwatchedResult(
  entry: SweepEntry,
  registry: QueryRegistry | undefined
): boolean {
  const query = registry?.[entry.spec.name];
  return (
    query !== undefined &&
    isResultQuery(query) &&
    entry.watchers === 0 &&
    entry.firstDone
  );
}

export function leaveUnwatchedResults(
  entries: readonly SweepEntry[],
  registry: QueryRegistry | undefined
): readonly SweepEntry[] {
  for (const entry of entries)
    entry.leftUnasked = isUnwatchedResult(entry, registry);
  return entries.filter((entry) => !entry.leftUnasked);
}

export function listsShowing(
  entries: Entries,
  registry: QueryRegistry | undefined,
  table: string
): readonly string[] {
  return sweepEntries(entries)
    .filter(({ spec: { name } }) => {
      const query = registry?.[name];
      if (query === undefined) return true;
      if (isResultQuery(query)) return false;
      return query.hydrates.length === 0 || query.hydrates.includes(table);
    })
    .map(({ scope }) => scope);
}

export function watchedLists(
  entries: Entries,
  registry: QueryRegistry | undefined
): readonly WatchedList[] {
  return sweepEntries(entries)
    .filter((entry) => !isUnwatchedResult(entry, registry))
    .map(({ scope, spec: { name }, watchers }) => ({
      scope,
      name,
      isWatched: watchers > 0,
    }));
}

type Forget = (answered: Iterable<string>) => Promise<void>;

export type LeftoverRows = {
  readonly during: (ask: () => Promise<void>) => Promise<Forget>;
  readonly forgetUnshown: () => Promise<void>;
};

export function leftoversOf(
  entries: ReadonlyMap<string, SweepEntry>,
  options: () => Pick<
    SubscriptionRuntimeOptions,
    'getMergeDeps' | 'queryRegistry'
  >
): LeftoverRows {
  const during: LeftoverRows['during'] = async (ask) => {
    const { getMergeDeps, queryRegistry } = options();
    const [unconfirmed] = await Promise.all([
      noteUnconfirmedRows(getMergeDeps()),
      ask(),
    ]);
    return async (answered) => {
      const settled = new Set(answered);
      await unconfirmed?.forget((table) =>
        listsShowing(entries, queryRegistry, table).every((scope) =>
          settled.has(scope)
        )
      );
    };
  };
  return {
    during,
    async forgetUnshown() {
      const forget = await during(() => Promise.resolve());
      await forget([]);
    },
  };
}

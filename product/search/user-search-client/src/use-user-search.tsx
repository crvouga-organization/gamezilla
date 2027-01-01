import { useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  useSyncEngine,
  useSyncEngineInstance,
} from '@platform/sync-engine-client/sync-engine-context';
import {
  drawRegion,
  type QueryRegion,
  queryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import type {
  QueryState,
  QueryWatchOptions,
} from '@platform/sync-engine-snapshots-client/query-state';
import {
  type DenialView,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  localHidersSql,
  localProfilesSql,
} from '@product/local-profiles-client/local-profiles';
import { useModeration } from '@product/moderation-client/moderation-context';
import { displayUsername } from '@product/moderation-shared/display';
import { useDenialView } from '@product/permissions-client/denial-surface';
import { useCan, useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { Handles } from '@product/test-ids-shared/handles';
import {
  type SearchPeopleResult,
  searchPeople,
} from '@product/user-search-shared/search-people-query';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import {
  searchTextOf,
  USER_SEARCH_DEBOUNCE_MS,
  USER_SEARCH_MAX_RESULTS,
} from '@product/user-search-shared/user-search-types';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';
import { createSearchDraft } from './search-draft';
import {
  createProfileChoices,
  useKnownUserProfiles,
} from './use-known-user-profiles';
import { useRankedProfiles } from './use-ranked-profiles';

function useDebouncedSearchQuery(
  query: Accessor<string>,
  canSearch: Accessor<boolean>
): Accessor<string> {
  const timers = useTimers();
  const [debouncedQuery, setDebouncedQuery] = createSignal('');
  const wanted = createMemo(() => (canSearch() ? searchTextOf(query()) : ''));
  createSteadyEffect(
    () => ({ trimmed: wanted(), allowed: canSearch() }),
    ({ trimmed, allowed }) => {
      if (!allowed || trimmed.length === 0) {
        setDebouncedQuery('');
        return;
      }

      const handle = timers.setTimeout(() => {
        if (untrack(debouncedQuery) === trimmed) return;
        setDebouncedQuery(trimmed);
      }, USER_SEARCH_DEBOUNCE_MS);

      return () => timers.clearTimeout(handle);
    }
  );

  return debouncedQuery;
}

type RemoteSnapshot = {
  readonly query: string;
  readonly region: QueryRegion<SearchPeopleResult>;
  readonly retrying: boolean;
  readonly refreshing: boolean;
};

function toRemoteSnapshot(
  query: string,
  state: QueryState<SearchPeopleResult>
): RemoteSnapshot {
  const sync = 'sync' in state ? state.sync : null;
  return {
    query,
    region: queryRegion(state, (value) => value),
    retrying: sync?.kind === 'retrying',
    refreshing: sync?.kind === 'refreshing',
  };
}

type PeopleSearchOptions = {
  readonly myId: Accessor<string>;
  readonly watch?: QueryWatchOptions;
  readonly onCompleted?: (query: string) => void;
};

function useRemotePeopleSearch(
  debouncedQuery: Accessor<string>,
  canSearch: Accessor<boolean>,
  options: PeopleSearchOptions
): Accessor<RemoteSnapshot | null> {
  const sync = useSyncEngineInstance();
  const [snapshot, setSnapshot] = createSignal<RemoteSnapshot | null>(null);

  createSteadyEffect(
    () => ({ query: debouncedQuery(), allowed: canSearch() }),
    ({ query, allowed }) => {
      if (!allowed || query.length === 0) {
        setSnapshot(null);
        return;
      }
      let completed = false;
      const watch = sync.openQuery(searchPeople, { query });
      const syncSnapshot = () => {
        const next = toRemoteSnapshot(query, watch.getSnapshot());
        setSnapshot(next);
        if (
          !completed &&
          next.region.kind === 'ready' &&
          !next.refreshing &&
          !next.retrying &&
          next.region.notice === null
        ) {
          completed = true;
          options.onCompleted?.(query);
        }
      };
      syncSnapshot();
      const unsubscribe = watch.subscribe(syncSnapshot, options.watch);
      return () => {
        unsubscribe();
      };
    }
  );

  return snapshot;
}

function createLocalFallbackResults(
  myId: Accessor<string>,
  debouncedQuery: Accessor<string>,
  moderation: ReturnType<typeof useModeration>,
  remote: Accessor<RemoteSnapshot | null>
) {
  const local = createQuery(() => localProfilesSql(myId(), debouncedQuery()));
  const ranked = useRankedProfiles(
    () => {
      const kind = remote()?.region.kind;
      if (!debouncedQuery() || kind === 'ready' || kind === 'denied') return [];
      return local.rows();
    },
    debouncedQuery,
    moderation,
    USER_SEARCH_MAX_RESULTS
  );
  return {
    profiles: ranked.profiles,
    isLoading: () => local.isLoading() || ranked.isLoading(),
  };
}

type RemoteFlags = {
  readonly awaitingSync: boolean;
  readonly rateLimited: boolean;
  readonly remoteFailed: boolean;
  readonly ready: boolean;
};

const IDLE_FLAGS: RemoteFlags = {
  awaitingSync: false,
  rateLimited: false,
  remoteFailed: false,
  ready: false,
};

function deriveRemoteFlags(remote: RemoteSnapshot | null): RemoteFlags {
  if (remote === null) return IDLE_FLAGS;
  return drawRegion(remote.region, {
    reading: () => ({
      awaitingSync: true,
      rateLimited: false,
      remoteFailed: false,
      ready: false,
    }),
    notDownloaded: (sync) => ({
      awaitingSync: !remote.retrying,
      rateLimited: remote.retrying,
      remoteFailed: sync === 'failed',
      ready: false,
    }),
    denied: () => IDLE_FLAGS,
    ready: ({ notice }) => ({
      awaitingSync: remote.refreshing || notice !== null,
      rateLimited: remote.retrying,
      remoteFailed: notice?.kind === 'failed',
      ready: true,
    }),
  });
}

export type UserSearchStateInputs = {
  readonly query: Accessor<string>;
  readonly debouncedQuery: Accessor<string>;
  readonly canSearch: Accessor<boolean>;
  readonly denied?: Accessor<boolean>;
  readonly localLoading: Accessor<boolean>;
  readonly results: Accessor<readonly UserSearchResult[]>;
  readonly awaitingSync: Accessor<boolean>;
  readonly rateLimited: Accessor<boolean>;
  readonly online: Accessor<boolean>;
  readonly lastError: Accessor<string | null>;
  readonly onRetry: () => Promise<unknown>;
};

export function createUserSearchState(input: UserSearchStateInputs) {
  const current = createMemo(() => {
    const query = searchTextOf(input.query());
    return (
      input.canSearch() && query.length > 0 && query === input.debouncedQuery()
    );
  });
  const denied = () => current() && input.denied?.() === true;
  const failed = createMemo(() => {
    const error = input.lastError();
    return (
      current() && input.awaitingSync() && error !== null && error.length > 0
    );
  });

  return {
    get denied() {
      return denied();
    },
    get results() {
      return current() && !denied() ? input.results() : [];
    },
    get searching() {
      const trimmed = searchTextOf(input.query());
      if (!input.canSearch() || trimmed.length === 0 || denied()) return false;
      if (trimmed !== input.debouncedQuery()) return true;
      if (input.localLoading()) return true;
      return (
        input.awaitingSync() &&
        input.online() &&
        !input.rateLimited() &&
        !failed()
      );
    },
    get rateLimited() {
      return current() && input.rateLimited();
    },
    get needsConnection() {
      return current() && input.awaitingSync() && !input.online();
    },
    get failed() {
      return failed();
    },
    get canSearch() {
      return input.canSearch();
    },
    retry: () => input.onRetry(),
  };
}

function useHiderIds(myId: Accessor<string>): {
  readonly ids: Accessor<ReadonlySet<string>>;
  readonly isLoading: Accessor<boolean>;
} {
  const hiders = createQuery(() => localHidersSql(myId()));
  const ids = createMemo(
    () =>
      new Set(
        hiders
          .rows()
          .map((row) => row.id)
          .filter((id) => id.length > 0)
      )
  );
  return { ids, isLoading: hiders.isLoading };
}

function selectSearchResults(args: {
  readonly remote: RemoteSnapshot | null;
  readonly localResults: readonly UserSearchResult[];
  readonly myId: string;
  readonly hidden: ReadonlySet<string>;
  readonly policy: ReturnType<typeof useModeration>;
}): readonly UserSearchResult[] {
  if (args.remote === null) return args.localResults;
  return drawRegion(args.remote.region, {
    reading: () => args.localResults,
    notDownloaded: () => args.localResults,
    denied: () => [],
    ready: ({ values }) => {
      const moderation = args.policy();
      return values.results.filter(
        (hit) =>
          hit.userId !== args.myId &&
          !args.hidden.has(hit.userId) &&
          !displayUsername(moderation, hit.username, hit.userId).masked
      );
    },
  });
}

export function useUserSearchField(
  active: Accessor<boolean>,
  onCompleted: (query: string) => void
) {
  const myId = useMyId();
  const canSearch = useCan(PERMISSION.peopleSearch);
  const [query, setQuery] = createSearchDraft(myId, canSearch);
  const visibleQuery = () => (active() ? query() : '');
  const debouncedQuery = useDebouncedSearchQuery(visibleQuery, canSearch);
  // Discoverability can change without a notification to a past searcher.
  const state = usePeopleSearch(visibleQuery, debouncedQuery, canSearch, {
    myId,
    watch: { asksAgain: true },
    onCompleted,
  });
  return { query, setQuery, state };
}

function usePeopleSearch(
  query: Accessor<string>,
  debouncedQuery: Accessor<string>,
  canSearch: Accessor<boolean>,
  options: PeopleSearchOptions = { myId: useMyId() }
) {
  const { myId } = options;
  const engine = useSyncEngine();
  const moderation = useModeration();
  const remoteState = useRemotePeopleSearch(debouncedQuery, canSearch, options);
  const local = createLocalFallbackResults(
    myId,
    debouncedQuery,
    moderation,
    remoteState
  );
  const hiders = useHiderIds(myId);
  const remoteFlags = createMemo(() => deriveRemoteFlags(remoteState()));
  const results = createMemo(() =>
    selectSearchResults({
      remote: remoteState(),
      localResults: local.profiles(),
      myId: myId(),
      hidden: hiders.ids(),
      policy: moderation,
    })
  );

  return createUserSearchState({
    query,
    debouncedQuery: () => remoteState()?.query ?? '',
    canSearch,
    denied: () => remoteState()?.region.kind === 'denied',
    localLoading: () =>
      remoteFlags().ready
        ? hiders.isLoading()
        : local.isLoading() || hiders.isLoading(),
    results,
    awaitingSync: () => remoteFlags().awaitingSync,
    rateLimited: () => remoteFlags().rateLimited,
    online: () => engine.status().online,
    lastError: () =>
      remoteFlags().remoteFailed
        ? (engine.status().lastError ?? 'Search failed')
        : engine.status().lastError,
    onRetry: () => engine.refreshQueries(),
  });
}

export function createPickerSession<T>(
  active: Accessor<boolean>,
  query: Accessor<string>,
  debounced: Accessor<string>,
  load: (query: Accessor<string>) => T
) {
  const term = createMemo(() => (active() ? searchTextOf(query()) : undefined));
  return createMemo(() => {
    const text = term();
    if (text === undefined || (text && debounced() !== text)) return undefined;
    return untrack(() => load(() => text));
  });
}

export function usePeoplePicker(
  query: Accessor<string>,
  listedIds: Accessor<ReadonlySet<string>>
) {
  const canSearch = useCan(PERMISSION.peopleSearch);
  const [open, setOpen] = createSteadySignal(canSearch, () => false);
  const active = createMemo(() => canSearch() && open());
  const debounced = useDebouncedSearchQuery(query, active);
  const live = createMemo(() => (active() ? searchTextOf(query()) : undefined));
  const known = createMemo(() => {
    const text = live();
    if (text === undefined) return undefined;
    return untrack(() => useKnownUserProfiles(() => text));
  });
  const remote = createPickerSession(active, query, debounced, (current) =>
    current() ? usePeopleSearch(current, current, canSearch) : undefined
  );
  const knownMatches = createMemo(() => known()?.matches());
  const remoteResults = createMemo(() => remote()?.results ?? []);
  const choices = createProfileChoices(knownMatches, listedIds, remoteResults);
  return {
    canSearch,
    setOpen,
    choices: () => choices(),
    searching: () =>
      active() &&
      ((known()?.isLoading() ?? true) ||
        (live() !== '' &&
          (debounced() !== live() || remote()?.searching === true))),
  };
}

export function useUserSearchDenial(): Accessor<DenialView> {
  const decision = useDecision(PERMISSION.peopleSearch);
  return useDenialView({
    get decision() {
      return decision();
    },
    subject: 'friends',
    testId: Handles.searchDenied,
  });
}

/** What a caller who may not search people sees instead of results. */
export function UserSearchDenied(): JSX.Element {
  const denial = useUserSearchDenial();
  return <Restriction denial={denial()} scope="task" />;
}

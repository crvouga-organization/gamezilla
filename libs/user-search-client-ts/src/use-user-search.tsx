import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { displayUsername } from '@libs/moderation-shared-ts/display';
import type { UserWritten } from '@libs/moderation-shared-ts/user-written';
import { useDenialView } from '@libs/permissions-client-ts/denial-surface';
import { useCan, useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  type SearchPeopleResult,
  searchPeople,
} from '@libs/user-search-shared-ts/search-people-query';
import { scoreUserSearchMatch } from '@libs/user-search-shared-ts/user-search-match';
import type { UserSearchResult } from '@libs/user-search-shared-ts/user-search-types';
import {
  USER_SEARCH_DEBOUNCE_MS,
  USER_SEARCH_MAX_RESULTS,
} from '@libs/user-search-shared-ts/user-search-types';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import {
  drawRegion,
  type QueryRegion,
  queryRegion,
} from '@pkgs/sync-engine-client-ts/query-region';
import {
  useSyncEngine,
  useSyncEngineInstance,
} from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { QueryState } from '@pkgs/sync-engine-snapshots-client-ts/query-state';
import {
  type DenialView,
  Restriction,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from 'solid-js';

type SearchHitRow = {
  readonly id: string;
  readonly username: UserWritten<'username'>;
  readonly avatar_config: string | null;
};

type HiderRow = {
  readonly id: string;
};

function emptySearchSql(): Sql<SearchHitRow> {
  return sql<SearchHitRow>`
    SELECT
      CAST(NULL AS TEXT) AS id,
      CAST(NULL AS TEXT) AS username,
      CAST(NULL AS TEXT) AS avatar_config
    WHERE false
  `;
}

function localHidersSql(myId: string): Sql<HiderRow> {
  if (myId.length === 0) {
    return sql<HiderRow>`SELECT CAST(NULL AS TEXT) AS id WHERE false`;
  }
  return sql<HiderRow>`
    SELECT their_block.blocker_id AS id
    FROM friends_blocks AS their_block
    LEFT JOIN friends_blocks AS my_block
      ON my_block.blocker_id = ${myId}
        AND my_block.blocked_id = their_block.blocker_id
        AND my_block.deleted_at IS NULL
    WHERE their_block.deleted_at IS NULL
      AND their_block.blocked_id = ${myId}
      AND my_block.blocker_id IS NULL
  `;
}

function localProfilesSql(myId: string, query: string): Sql<SearchHitRow> {
  if (myId.length === 0 || query.length === 0) {
    return emptySearchSql();
  }
  return sql<SearchHitRow>`
    SELECT
      p.id,
      p.username,
      p.avatar_config
    FROM profile AS p
    WHERE p.id <> ${myId}
      AND p.deleted_at IS NULL
      AND p.username_norm <> ''
      AND NOT EXISTS (
        SELECT 1
        FROM (${localHidersSql(myId)}) AS hider
        WHERE hider.id = p.id
      )
    ORDER BY p.username_norm ASC
  `;
}

function useDebouncedSearchQuery(
  query: Accessor<string>,
  canSearch: Accessor<boolean>
): Accessor<string> {
  const timers = useTimers();
  const [debouncedQuery, setDebouncedQuery] = createSignal('');
  const wanted = createMemo(() => query().trim());
  createEffect(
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
  readonly region: QueryRegion<SearchPeopleResult>;
  readonly retrying: boolean;
  readonly refreshing: boolean;
};

function toRemoteSnapshot(
  state: QueryState<SearchPeopleResult>
): RemoteSnapshot {
  const sync = 'sync' in state ? state.sync : null;
  return {
    region: queryRegion(state, (value) => value),
    retrying: sync?.kind === 'retrying',
    refreshing: sync?.kind === 'refreshing',
  };
}

function useRemotePeopleSearch(
  debouncedQuery: Accessor<string>,
  canSearch: Accessor<boolean>,
  onCompleted: ((query: string) => void) | undefined
): Accessor<RemoteSnapshot | null> {
  const sync = useSyncEngineInstance();
  const [snapshot, setSnapshot] = createSignal<RemoteSnapshot | null>(null);

  createEffect(
    () => ({ query: debouncedQuery(), allowed: canSearch() }),
    ({ query, allowed }) => {
      if (!allowed || query.length === 0) {
        setSnapshot(null);
        return;
      }
      let completed = false;
      const watch = sync.openQuery(searchPeople, { query });
      const syncSnapshot = () => {
        const next = toRemoteSnapshot(watch.getSnapshot());
        setSnapshot(next);
        if (
          !completed &&
          next.region.kind === 'ready' &&
          !next.refreshing &&
          !next.retrying &&
          next.region.notice === null
        ) {
          completed = true;
          onCompleted?.(query);
        }
      };
      syncSnapshot();
      const unsubscribe = watch.subscribe(syncSnapshot);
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
  moderation: ReturnType<typeof useModeration>
) {
  const local = createQuery(() => localProfilesSql(myId(), debouncedQuery()));
  const results = createMemo((): readonly UserSearchResult[] => {
    const query = debouncedQuery();
    if (query.length === 0) return [];
    const policy = moderation();
    const scored: {
      readonly score: number;
      readonly name: string;
      readonly hit: UserSearchResult;
    }[] = [];
    for (const row of local.rows()) {
      if (row.id.length === 0) continue;
      const shown = displayUsername(policy, row.username, row.id);
      if (shown.masked || shown.text === null || shown.text.length === 0) {
        continue;
      }
      const score = scoreUserSearchMatch(query, {
        userId: row.id,
        username: shown.text,
      });
      if (score === null) continue;
      scored.push({
        score,
        name: shown.text.toLowerCase(),
        hit: {
          userId: row.id,
          username: row.username,
          avatarConfig: row.avatar_config,
        },
      });
    }
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        a.name.localeCompare(b.name, 'en') ||
        a.hit.userId.localeCompare(b.hit.userId, 'en')
    );
    return scored.slice(0, USER_SEARCH_MAX_RESULTS).map((entry) => entry.hit);
  });
  return { local, results };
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
  readonly localLoading: Accessor<boolean>;
  readonly results: Accessor<readonly UserSearchResult[]>;
  readonly awaitingSync: Accessor<boolean>;
  readonly rateLimited: Accessor<boolean>;
  readonly online: Accessor<boolean>;
  readonly lastError: Accessor<string | null>;
  readonly onRetry: () => void;
};

export function createUserSearchState(input: UserSearchStateInputs) {
  const current = createMemo(() => {
    const query = input.query().trim();
    return (
      input.canSearch() && query.length > 0 && query === input.debouncedQuery()
    );
  });
  const failed = createMemo(() => {
    const error = input.lastError();
    return (
      current() && input.awaitingSync() && error !== null && error.length > 0
    );
  });

  return {
    get results() {
      return current() ? input.results() : [];
    },
    get searching() {
      const trimmed = input.query().trim();
      if (!input.canSearch() || trimmed.length === 0) return false;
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
    retry() {
      input.onRetry();
    },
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

export function useDebouncedUserSearchEffect(
  query: Accessor<string>,
  onCompleted?: (query: string) => void
) {
  const canSearch = useCan(PERMISSION.peopleSearch);
  const myId = useMyId();
  const engine = useSyncEngine();
  const moderation = useModeration();
  const debouncedQuery = useDebouncedSearchQuery(query, canSearch);
  const remoteState = useRemotePeopleSearch(
    debouncedQuery,
    canSearch,
    onCompleted
  );
  const { local, results: localResults } = createLocalFallbackResults(
    myId,
    debouncedQuery,
    moderation
  );
  const hiders = useHiderIds(myId);
  const remoteFlags = createMemo(() => deriveRemoteFlags(remoteState()));
  const results = createMemo(() =>
    selectSearchResults({
      remote: remoteState(),
      localResults: localResults(),
      myId: myId(),
      hidden: hiders.ids(),
      policy: moderation,
    })
  );

  return createUserSearchState({
    query,
    debouncedQuery,
    canSearch,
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
    onRetry: () => {
      void engine.refreshQueries();
    },
  });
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

import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  type QueryRegion,
  queryRegionPair,
} from '@platform/sync-engine-snapshots-client/query-region';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  matchKeptActivity,
  matchKeptRecord,
  withKeptActivity,
  withKeptRecord,
} from '@product/game-matchmaking-shared/profile-kept-games';
import {
  type MatchActivityEntry,
  type MatchRecordCounts,
  matchActivity,
  matchRecord,
} from '@product/game-matchmaking-shared/profile-match-queries';
import { useDecisionRead } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Match, Show, Switch } from 'solid-js';
import {
  type MatchActivityState,
  ProfileMatchActivityView,
} from './profile-match-activity-view';
import { MatchActivityPlaceholder } from './profile-match-placeholders';
import { useProfileMatchGame } from './use-profile-match-game';

type PlayedMatches = {
  readonly totals: MatchRecordCounts;
  readonly recent: readonly MatchActivityEntry[];
};

function playedMatches(userId: () => string) {
  const record = createQuery(matchRecord, () => ({ userId: userId() }));
  const activity = createQuery(matchActivity, () => ({ userId: userId() }));
  return createMemo(
    (): QueryRegion<PlayedMatches> =>
      queryRegionPair(record(), activity(), (totals, latest) => ({
        totals,
        recent: latest.recent,
      }))
  );
}

function withKeptMatches(
  userId: () => string,
  played: Accessor<Extract<QueryRegion<PlayedMatches>, { kind: 'ready' }>>
) {
  const record = createQuery(matchKeptRecord, () => ({ userId: userId() }));
  const activity = createQuery(matchKeptActivity, () => ({
    userId: userId(),
  }));
  return createMemo((): QueryRegion<PlayedMatches> => {
    const kept = queryRegionPair(record(), activity(), (totals, latest) => ({
      totals,
      recent: latest.recent,
    }));
    if (kept.kind !== 'ready') return kept;
    const shown = played();
    return {
      kind: 'ready',
      values: {
        totals: withKeptRecord(shown.values.totals, kept.values.totals),
        recent: withKeptActivity(shown.values.recent, kept.values.recent),
      },
      notice: shown.notice ?? kept.notice,
    };
  });
}

function MatchActivityOf(props: {
  readonly matches: QueryRegion<PlayedMatches>;
}): JSX.Element {
  const engine = useSyncEngine();
  const describeGame = useProfileMatchGame();
  const state = createMemo((): MatchActivityState => {
    const matches = props.matches;
    if (matches.kind !== 'ready') return matches;
    return {
      ...matches,
      values: {
        ...matches.values.totals,
        recent: matches.values.recent.map((entry) => {
          const game = describeGame(entry.gameId);
          return {
            game: game.name,
            gameId: game.id,
            result: entry.result,
            started: entry.startedAt,
          };
        }),
      },
    };
  });
  return (
    <ProfileMatchActivityView
      state={state()}
      onRetry={() => engine.refreshQueries()}
    />
  );
}

function KeptMatchActivity(props: {
  readonly userId: string;
  readonly played: Extract<QueryRegion<PlayedMatches>, { kind: 'ready' }>;
}): JSX.Element {
  const matches = withKeptMatches(
    () => props.userId,
    () => props.played
  );
  return <MatchActivityOf matches={matches()} />;
}

/** Games kept from spaces are asked for once the played record has landed, so they never share the profile's first read. The section keeps its placeholder until both reads are in. */
export function SyncedMatchActivity(props: {
  readonly userId: string;
}): JSX.Element {
  const played = playedMatches(() => props.userId);
  const ready = createMemo(() => {
    const current = played();
    return current.kind === 'ready' ? current : undefined;
  });
  return (
    <Show when={ready()} fallback={<MatchActivityOf matches={played()} />}>
      {(shown) => <KeptMatchActivity userId={props.userId} played={shown()} />}
    </Show>
  );
}

/** The person's match record and latest finishes, read from the synced results. */
export function ProfileMatchActivity(props: {
  readonly userId?: string | undefined;
}): JSX.Element {
  const permission = useDecisionRead(PERMISSION.matchmakingView);
  const myId = useMyId();
  const targetId = () => props.userId ?? myId();
  return (
    <Switch>
      <Match when={permission.isLoading()}>
        <MatchActivityPlaceholder />
      </Match>
      <Match when={permission.decision().allowed && targetId() !== ''}>
        <SyncedMatchActivity userId={targetId()} />
      </Match>
    </Switch>
  );
}

import { present } from '@platform/assert-shared/present';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  type QueryRegion,
  queryRegion,
  queryRegionPair,
} from '@platform/sync-engine-snapshots-client/query-region';
import type { QueryState } from '@platform/sync-engine-snapshots-client/query-state';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  matchKeptActivity,
  matchKeptRecord,
  withKeptActivity,
  withKeptRecord,
} from '@product/game-matchmaking-shared/profile-kept-games';
import {
  matchActivity,
  matchRecord,
} from '@product/game-matchmaking-shared/profile-match-queries';
import { useDecisionRead } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Match, Switch } from 'solid-js';
import { ProfileMatchActivityView } from './profile-match-activity-view';
import { MatchActivityPlaceholder } from './profile-match-placeholders';
import { useProfileMatchGame } from './use-profile-match-game';

function withKeptGames<T, R>(
  played: Accessor<QueryState<T>>,
  openKept: () => Accessor<QueryState<T>>,
  merge: (played: T, kept: T) => R
): Accessor<QueryRegion<R>> {
  const pending = createMemo(() => {
    const state = queryRegion(played(), (value) => value);
    return state.kind === 'ready' ? null : state;
  });
  const kept = createMemo(() => (pending() === null ? openKept() : undefined));
  return createMemo((): QueryRegion<R> => {
    const saved = kept();
    if (saved) return queryRegionPair(played(), saved(), merge);
    return present(pending(), 'matched games awaiting access or download');
  });
}

/** Only ask for games from spaces after the corresponding matched games arrive. */
export function SyncedMatchActivity(props: {
  readonly userId: string;
}): JSX.Element {
  const engine = useSyncEngine();
  const describeGame = useProfileMatchGame();
  const params = () => ({ userId: props.userId });
  const record = createQuery(matchRecord, params);
  const activity = createQuery(matchActivity, params);
  const stats = withKeptGames(
    record,
    () => createQuery(matchKeptRecord, params),
    withKeptRecord
  );
  const history = withKeptGames(
    activity,
    () => createQuery(matchKeptActivity, params),
    (played, kept) =>
      withKeptActivity(played.recent, kept.recent).map((entry) => {
        const game = describeGame(entry.gameId);
        return {
          game: game.name,
          gameId: game.id,
          result: entry.result,
          started: entry.startedAt,
        };
      })
  );
  return (
    <ProfileMatchActivityView
      state={{ stats: stats(), history: history() }}
      onRetry={() => engine.refreshQueries()}
    />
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

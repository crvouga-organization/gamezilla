import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { queryRegionPair } from '@platform/sync-engine-snapshots-client/query-region';
import { useMyId } from '@product/auth-client/use-current-user';
import { GameReference } from '@product/collab-ui-client/space-directory';
import {
  matchActivity,
  matchRecord,
} from '@product/game-matchmaking-shared/profile-match-queries';
import { useDecisionRead } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Switch } from 'solid-js';
import {
  type MatchActivityState,
  ProfileMatchActivityView,
} from './profile-match-activity-view';
import { MatchActivityPlaceholder } from './profile-match-placeholders';
import { useProfileMatchGame } from './use-profile-match-game';

export function SyncedMatchActivity(props: {
  readonly userId: string;
}): JSX.Element {
  const engine = useSyncEngine();
  const record = createQuery(matchRecord, () => ({ userId: props.userId }));
  const activity = createQuery(matchActivity, () => ({ userId: props.userId }));
  const describeGame = useProfileMatchGame();
  const state = createMemo(
    (): MatchActivityState =>
      queryRegionPair(record(), activity(), (totals, latest) => ({
        ...totals,
        recent: latest.recent.map((entry) => {
          const game = describeGame(entry.gameId);
          return {
            game: game.name,
            gameId: game.id,
            result: entry.result,
            started: entry.startedAt,
          };
        }),
      }))
  );
  return (
    <ProfileMatchActivityView
      state={state()}
      onRetry={() => void engine.refreshQueries()}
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

export function GameArtSlot(props: { readonly gameId: string }): JSX.Element {
  return <GameReference gameId={props.gameId} />;
}

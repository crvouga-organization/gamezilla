import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  matchActivity,
  matchRecord,
} from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import { useDecisionRead } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { GameReference } from '@pkgs/collab-ui-client-ts/space-directory';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { queryRegionPair } from '@pkgs/sync-engine-client-ts/query-region';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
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

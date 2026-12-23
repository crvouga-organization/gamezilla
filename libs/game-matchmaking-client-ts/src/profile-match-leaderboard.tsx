import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  type MatchSpeedFilter,
  matchLeaderboard,
} from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import { useDecisionRead } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { AccountAutomationBadge } from '@libs/profile-client-ts/account-automation-badge';
import { useProfileColumn } from '@libs/profile-client-ts/use-profile-column';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { queryRegion } from '@pkgs/sync-engine-client-ts/query-region';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Switch } from 'solid-js';
import {
  type MatchLeaderboardState,
  ProfileMatchLeaderboardView,
} from './profile-match-leaderboard-view';
import { MatchLeaderboardSectionPlaceholder } from './profile-match-placeholders';
import { useProfileMatchGame } from './use-profile-match-game';
import { useShownName } from './use-shown-name';

function Opponent(props: { readonly person: string }): JSX.Element {
  const name = useShownName(() => props.person);
  const kind = useProfileColumn(() => props.person, 'accountKind');
  return (
    <>
      {name()}{' '}
      <AccountAutomationBadge
        profileId={props.person}
        isBot={!kind.isLoading() && kind.value() === 'synthetic'}
      />
    </>
  );
}

function speedRanking(userId: () => string, filter: MatchSpeedFilter) {
  const board = createQuery(matchLeaderboard, () => ({
    userId: userId(),
    filter,
  }));
  return createMemo(() => {
    const current = queryRegion(board(), (result) => result);
    if (current.kind !== 'ready') return current;
    const scope = current.values.filter;
    if (scope?.gameId !== filter.gameId || scope.speed !== filter.speed)
      return { kind: 'not_downloaded', sync: 'failed' } as const;
    return { ...current, values: current.values.overall };
  });
}

export function SyncedMatchLeaderboard(props: {
  readonly userId: string;
  readonly viewerId?: string;
  readonly onFindMatch?: (() => void) | undefined;
}): JSX.Element {
  const engine = useSyncEngine();
  const board = createQuery(matchLeaderboard, () => ({
    userId: props.userId,
  }));
  const describeGame = useProfileMatchGame();
  const state = createMemo(
    (): MatchLeaderboardState =>
      queryRegion(board(), (result) => ({
        ...result.overall,
        games: result.games.map((game) => ({
          ...game,
          name: describeGame(game.id).name,
        })),
      }))
  );
  const ownerId = () => props.userId;
  return (
    <ProfileMatchLeaderboardView
      state={state()}
      myId={props.viewerId ?? props.userId}
      ownerId={props.userId}
      readSpeed={(filter) => speedRanking(ownerId, filter)}
      name={(person) => <Opponent person={person} />}
      onRetry={() => void engine.refreshQueries()}
      onFindMatch={props.onFindMatch}
    />
  );
}

/** Only the matched games the current person can see contribute to their board. */
export function ProfileMatchLeaderboard(props: {
  readonly userId?: string | undefined;
}): JSX.Element {
  const router = useRouter();
  const permission = useDecisionRead(PERMISSION.matchmakingView);
  const myId = useMyId();
  const targetId = () => props.userId ?? myId();
  return (
    <Switch>
      <Match when={permission.isLoading()}>
        <MatchLeaderboardSectionPlaceholder />
      </Match>
      <Match when={permission.decision().allowed && targetId() !== ''}>
        <SyncedMatchLeaderboard
          userId={targetId()}
          viewerId={myId()}
          onFindMatch={() => router.push('/')}
        />
      </Match>
    </Switch>
  );
}

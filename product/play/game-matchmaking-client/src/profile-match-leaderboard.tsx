import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  type QueryRegion,
  queryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  type MatchSpeedFilter,
  matchLeaderboard,
  matchRecord,
} from '@product/game-matchmaking-shared/profile-match-queries';
import { useDecisionRead } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { AccountAutomationBadge } from '@product/profile-client/account-automation-badge';
import { useProfileColumn } from '@product/profile-client/use-profile-column';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import {
  type MatchLeaderboardState,
  ProfileMatchLeaderboardView,
} from './profile-match-leaderboard-view';
import { MatchLeaderboardSectionPlaceholder } from './profile-match-placeholders';
import { RatingLeaderboard } from './rating-leaderboard';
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
  return (
    <ProfileMatchLeaderboardView
      state={state()}
      myId={props.viewerId ?? props.userId}
      ownerId={props.userId}
      readSpeed={(filter) => speedRanking(() => props.userId, filter)}
      name={(person) => <Opponent person={person} />}
      onRetry={() => engine.refreshQueries()}
      onFindMatch={props.onFindMatch}
    />
  );
}

export function isRecordStillArriving(region: QueryRegion<unknown>): boolean {
  if (region.kind === 'reading') return true;
  return region.kind === 'not_downloaded' && region.sync === 'downloading';
}

export function LeaderboardAfterRecord(props: {
  readonly userId: string;
  readonly viewerId: string;
  readonly onFindMatch: () => void;
}): JSX.Element {
  const record = createQuery(matchRecord, () => ({ userId: props.userId }));
  const arriving = createMemo(() =>
    isRecordStillArriving(queryRegion(record(), (value) => value))
  );
  return (
    <Show when={!arriving()} fallback={<MatchLeaderboardSectionPlaceholder />}>
      <SyncedMatchLeaderboard
        userId={props.userId}
        viewerId={props.viewerId}
        onFindMatch={props.onFindMatch}
      />
    </Show>
  );
}

/** Only the matched games the current person can see contribute to their board. It is asked for once the match record has landed, so it never shares the profile's first read. */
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
        <Section purpose="orderedTasks">
          <Show when={targetId() === myId()}>
            <RatingLeaderboard />
          </Show>
          <LeaderboardAfterRecord
            userId={targetId()}
            viewerId={myId()}
            onFindMatch={() => router.push('/')}
          />
        </Section>
      </Match>
    </Switch>
  );
}

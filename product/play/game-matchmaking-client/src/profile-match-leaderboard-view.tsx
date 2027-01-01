import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  drawRegion,
  type QueryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Selection } from '@platform/ui-semantic-client/semantic-selection';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type {
  MatchSpeedFilter,
  MatchStanding,
} from '@product/game-matchmaking-shared/profile-match-queries';
import { WinRanking } from '@product/game-ui-client/game-result/completion';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';
import { MatchResultsNotDownloaded } from './match-results-not-downloaded';
import {
  LeaderboardPanel,
  useLeaderboardFilters,
} from './profile-leaderboards-view';
import { MatchLeaderboardPlaceholder } from './profile-match-placeholders';
import { SavedResultsCaption } from './saved-results-caption';
import { SpeedName } from './speed-name';

type Places = {
  readonly total?: number;
  readonly outsideLeaders?: MatchStanding | undefined;
  readonly entries: readonly MatchStanding[];
};
type GameMatchLeaderboard = Places & {
  readonly id: string;
  readonly name: string;
  readonly speeds?: readonly MatchSpeedFilter['speed'][] | undefined;
};

type MatchLeaderboardValues = Places & {
  readonly games: readonly GameMatchLeaderboard[];
};

export type MatchLeaderboardState = QueryRegion<MatchLeaderboardValues>;

function BoardCaption(props: {
  board: Places;
  owner: string;
  viewer: string;
  name: (person: string) => JSX.Element;
}): JSX.Element {
  const standing = () =>
    props.board.outsideLeaders ??
    props.board.entries.find((row) => row.person === props.owner);
  return (
    <>
      <Phrase purpose="metadata">
        <Show
          when={props.owner === props.viewer}
          fallback={<Trans>Wins in this player’s completed rated games</Trans>}
        >
          <Trans>Wins in your completed rated games</Trans>
        </Show>
      </Phrase>
      <Show when={standing()}>
        {(row) => (
          <Phrase purpose="metadata">
            <Show
              when={props.owner === props.viewer}
              fallback={props.name(props.owner)}
            >
              <Trans>You</Trans>
            </Show>
            {' · '}
            <Trans>
              #{row().rank} of {props.board.total ?? props.board.entries.length}
            </Trans>
            {' · '}
            <Plural value={row().wins} one="# win" other="# wins" />
            {' · '}
            <Plural value={row().games} one="# match" other="# matches" />
          </Phrase>
        )}
      </Show>
    </>
  );
}

function EmptyStandings(props: {
  readonly own: boolean;
  readonly onFindMatch: (() => void) | undefined;
}): JSX.Element {
  const findMatch = () => {
    const find = props.onFindMatch;
    return find === undefined
      ? undefined
      : { label: <Trans>Find a match</Trans>, onClick: find };
  };
  return (
    <Empty
      scope="section"
      subject="tournaments"
      title={<Trans>No rated matches yet</Trans>}
      body={
        <Show
          when={props.own}
          fallback={
            <Trans>This player has no completed rated games yet.</Trans>
          }
        >
          <Trans>Finish a rated game to rank against your opponents.</Trans>
        </Show>
      }
      action={findMatch()}
      dataSet={{ testid: 'profile-leaderboard-empty' }}
    />
  );
}

type RankingProps = {
  readonly myId: string;
  readonly ownerId?: string | undefined;
  readonly name: (person: string) => JSX.Element;
  readonly onRetry: () => Promise<unknown>;
  readonly onFindMatch?: (() => void) | undefined;
};

const INITIAL_PLACES = 3;

function playerComparison(board: Places, viewer: string) {
  const leader = board.entries[0];
  if (!viewer || !leader) return null;
  if (board.outsideLeaders?.person === viewer) {
    const player = board.outsideLeaders;
    return { player, gap: leader.wins - player.wins, rows: [leader, player] };
  }
  const index = board.entries.findIndex((row) => row.person === viewer);
  const player = board.entries[index];
  if (!player || index < INITIAL_PLACES) return null;
  const start = Math.min(index - 1, board.entries.length - INITIAL_PLACES);
  return {
    player,
    gap: leader.wins - player.wins,
    rows: board.entries.slice(start, start + INITIAL_PLACES),
  };
}

function RankedPlayers(props: { profile: RankingProps; board: Places }) {
  const { t } = useLingui();
  const [focused, focus] = createSignal(false);
  const comparison = createMemo(() =>
    playerComparison(props.board, props.profile.myId)
  );
  return (
    <>
      <BoardCaption
        board={props.board}
        owner={props.profile.ownerId ?? props.profile.myId}
        viewer={props.profile.myId}
        name={props.profile.name}
      />
      <Show when={props.board.entries.length < (props.board.total ?? 0)}>
        <Phrase purpose="metadata">
          <Trans>
            The leaders list includes the first {props.board.entries.length} of{' '}
            {props.board.total} players.
          </Trans>
        </Phrase>
      </Show>
      <Show when={comparison()}>
        {(place) => (
          <>
            <Action
              scope="item"
              purpose="alternative"
              label={focused() ? t`Show leaders` : t`Find my place`}
              run={() => focus((active) => !active)}
            />
            <Narrative purpose="metadata" update="event">
              <Show when={focused()} fallback={<Trans>Showing leaders</Trans>}>
                <Trans>You’re #{place().player.rank}</Trans>
                {' · '}
                <Plural
                  value={place().gap}
                  _0="Tied for first place"
                  one="# win behind first place"
                  other="# wins behind first place"
                />
              </Show>
            </Narrative>
          </>
        )}
      </Show>
      <WinRanking
        pageSize={INITIAL_PLACES}
        entries={(focused() && comparison()?.rows) || props.board.entries}
        myId={props.profile.myId}
        name={props.profile.name}
      />
    </>
  );
}

function Ranking(props: { profile: RankingProps; board: Places }) {
  const own = () =>
    !props.profile.ownerId || props.profile.ownerId === props.profile.myId;
  return (
    <Show
      when={props.board.entries.length ? props.board : null}
      keyed
      fallback={
        <EmptyStandings
          own={own()}
          onFindMatch={own() ? props.profile.onFindMatch : undefined}
        />
      }
    >
      {(board) => <RankedPlayers profile={props.profile} board={board} />}
    </Show>
  );
}

function BoardRegion<T extends Places>(props: {
  state: QueryRegion<T>;
  filtered?: boolean;
  onRetry: () => Promise<unknown>;
  children: (values: T) => JSX.Element;
}) {
  return (
    <>
      {drawRegion(props.state, {
        reading: () => <MatchLeaderboardPlaceholder />,
        notDownloaded: (sync) =>
          sync === 'downloading' ? (
            <MatchLeaderboardPlaceholder />
          ) : (
            <MatchResultsNotDownloaded
              sync={sync}
              onRetry={() => props.onRetry()}
            />
          ),
        denied: () => (
          <Empty
            scope="section"
            subject="tournaments"
            title={<Trans>Rankings are unavailable</Trans>}
            body={
              <Trans>This account can’t see match results right now.</Trans>
            }
            dataSet={{ testid: 'profile-leaderboard-denied' }}
          />
        ),
        ready: (state) => (
          <Section purpose="sequence">
            <SavedResultsCaption
              notice={props.filtered ? null : state.notice}
            />
            {props.children(state.values)}
          </Section>
        ),
      })}
    </>
  );
}

type ReadSpeed = (filter: MatchSpeedFilter) => Accessor<QueryRegion<Places>>;

function GameSelection(props: {
  readonly games: readonly GameMatchLeaderboard[];
  readonly current: string;
  readonly change: (id: string) => void;
}) {
  const { t } = useLingui();
  return (
    <Selection
      purpose="resource"
      accessibleName={t`Choose leaderboard game`}
      labelledByHeading
      question={t`Choose a game`}
      value={props.current}
      options={[
        { label: t`All games`, value: '' },
        ...props.games.map((game) => ({ label: game.name, value: game.id })),
      ]}
      change={props.change}
      inputDataSet={{ testid: 'profile-leaderboard-game' }}
    />
  );
}

function SpeedSelection(props: {
  readonly speeds: readonly MatchSpeedFilter['speed'][];
  readonly selected: string;
  readonly change: (speed: string) => void;
}) {
  const { t } = useLingui();
  const options = createMemo(() => [
    { label: t`All speeds`, value: '' },
    ...props.speeds.map((speed) => ({
      value: speed,
      label: <SpeedName speed={speed} />,
    })),
  ]);
  return (
    <Selection
      purpose="resource"
      accessibleName={t`Choose leaderboard speed`}
      labelledByHeading
      question={t`Choose a speed`}
      value={props.selected}
      options={options()}
      change={props.change}
      inputDataSet={{ testid: 'profile-leaderboard-speed' }}
    />
  );
}

function SpeedRanking(props: {
  profile: RankingProps;
  read: ReadSpeed;
  filter: MatchSpeedFilter;
}) {
  const board = props.read(props.filter);
  return (
    <BoardRegion state={board()} onRetry={props.profile.onRetry}>
      {(values) => <Ranking profile={props.profile} board={values} />}
    </BoardRegion>
  );
}

type LeaderboardProps = RankingProps & {
  readonly state: MatchLeaderboardState;
  readonly readSpeed?: ReadSpeed;
};

function useWinFilters(props: LeaderboardProps) {
  const filters = useLeaderboardFilters();
  const [choice, choose] = filters?.game ?? createSignal('');
  const [speed, selectSpeed] = filters?.speed ?? createSignal('');
  const games = () =>
    props.state.kind === 'ready' ? props.state.values.games : [];
  const current = () => games().find((game) => game.id === choice());
  const active = () => (games().length === 1 ? games()[0] : current());
  const speeds = () => active()?.speeds ?? [];
  const filter = createMemo(() => {
    const game = active();
    const selected = speeds().find((item) => item === speed());
    return game && selected && props.readSpeed
      ? { scope: { gameId: game.id, speed: selected }, read: props.readSpeed }
      : null;
  });
  const changeGame = (id: string) => {
    selectSpeed('');
    choose(id);
  };
  return { games, current, active, speeds, filter, changeGame, selectSpeed };
}

/** The wins earned by the person and each opponent in the matches they played together. */
export function ProfileMatchLeaderboardView(
  props: LeaderboardProps
): JSX.Element {
  const { games, current, active, speeds, filter, changeGame, selectSpeed } =
    useWinFilters(props);
  return (
    <LeaderboardPanel metric="wins">
      <BoardRegion
        state={props.state}
        onRetry={props.onRetry}
        filtered={filter() !== null}
      >
        {(values) => (
          <>
            <Show when={games().length === 1 && active()}>
              {(game) => <Narrative purpose="detail">{game().name}</Narrative>}
            </Show>
            <Show when={games().length > 1}>
              <GameSelection
                games={games()}
                current={current()?.id ?? ''}
                change={changeGame}
              />
            </Show>
            <Show when={props.readSpeed && speeds().length > 1}>
              <SpeedSelection
                speeds={speeds()}
                selected={filter()?.scope.speed ?? ''}
                change={selectSpeed}
              />
            </Show>
            <Show
              when={filter()}
              keyed
              fallback={<Ranking profile={props} board={current() ?? values} />}
            >
              {({ read, scope }) => (
                <SpeedRanking profile={props} read={read} filter={scope} />
              )}
            </Show>
          </>
        )}
      </BoardRegion>
    </LeaderboardPanel>
  );
}

import type {
  MatchSpeedFilter,
  MatchStanding,
} from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import { GameInformation } from '@pkgs/game-ui-client-ts/game-activity';
import { WinRanking } from '@pkgs/game-ui-client-ts/game-result/completion';
import { Plural, Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  drawRegion,
  type QueryRegion,
} from '@pkgs/sync-engine-client-ts/query-region';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Selection } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';
import { MatchResultsNotDownloaded } from './match-results-not-downloaded';
import { MatchLeaderboardPlaceholder } from './profile-match-placeholders';
import { SavedResultsCaption } from './saved-results-caption';
import { SpeedName } from './speed-name';

type Places = {
  readonly total?: number;
  readonly outsideLeaders?: MatchStanding | undefined;
  readonly entries: readonly MatchStanding[];
};
export type GameMatchLeaderboard = Places & {
  readonly id: string;
  readonly name: string;
  readonly speeds?: readonly MatchSpeedFilter['speed'][] | undefined;
};

export type MatchLeaderboardValues = Places & {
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
          fallback={
            <Trans>Wins in this player’s completed matched games</Trans>
          }
        >
          <Trans>Wins in your completed matched games</Trans>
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
      title={<Trans>No rankings yet</Trans>}
      body={
        <Show
          when={props.own}
          fallback={
            <Trans>This player has no completed matches to rank yet.</Trans>
          }
        >
          <Trans>Finish a matched game to rank against your opponents.</Trans>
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
  readonly onRetry: () => void;
  readonly onFindMatch?: (() => void) | undefined;
};

function Ranking(props: { profile: RankingProps; board: Places }) {
  const own = () =>
    !props.profile.ownerId || props.profile.ownerId === props.profile.myId;
  return (
    <Show
      when={props.board.entries.length}
      fallback={
        <EmptyStandings
          own={own()}
          onFindMatch={own() ? props.profile.onFindMatch : undefined}
        />
      }
    >
      <BoardCaption
        board={props.board}
        owner={props.profile.ownerId ?? props.profile.myId}
        viewer={props.profile.myId}
        name={props.profile.name}
      />
      <WinRanking
        entries={props.board.entries}
        myId={props.profile.myId}
        name={props.profile.name}
      />
    </Show>
  );
}

function BoardRegion<T extends Places>(props: {
  state: QueryRegion<T>;
  filtered?: boolean;
  onRetry: () => void;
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

/** The wins earned by the person and each opponent in the matches they played together. */
export function ProfileMatchLeaderboardView(
  props: LeaderboardProps
): JSX.Element {
  const [choice, choose] = createSignal('');
  const [speed, selectSpeed] = createSignal('');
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
  return (
    <GameInformation topic="standings">
      <BoardRegion
        state={props.state}
        onRetry={props.onRetry}
        filtered={filter() !== null}
      >
        {(values) => (
          <>
            <Show when={games().length > 1}>
              <GameSelection
                games={games()}
                current={current()?.id ?? ''}
                change={(id) => {
                  selectSpeed('');
                  choose(id);
                }}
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
    </GameInformation>
  );
}

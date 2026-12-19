import type { MatchStanding } from '@libs/game-matchmaking-shared-ts/profile-match-queries';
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
import { createSignal, Match, Show, Switch } from 'solid-js';
import { MatchResultsNotDownloaded } from './match-results-not-downloaded';
import { MatchLeaderboardPlaceholder } from './profile-match-placeholders';
import { SavedResultsCaption } from './saved-results-caption';

type Places = {
  readonly total?: number;
  readonly outsideLeaders?: MatchStanding | undefined;
  readonly entries: readonly MatchStanding[];
};
export type GameMatchLeaderboard = Places & {
  readonly id: string;
  readonly name: string;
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

function Standings(props: {
  readonly values: MatchLeaderboardValues;
  readonly myId: string;
  readonly ownerId?: string | undefined;
  readonly name: (person: string) => JSX.Element;
  readonly onFindMatch: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const [choice, choose] = createSignal('');
  const current = () => props.values.games.find((game) => game.id === choice());
  const options = () => [
    { label: t`All games`, value: '' },
    ...props.values.games.map((game) => ({ label: game.name, value: game.id })),
  ];
  const entries = () => current()?.entries ?? props.values.entries;
  return (
    <Switch
      fallback={
        <EmptyStandings
          own={!props.ownerId || props.ownerId === props.myId}
          onFindMatch={props.onFindMatch}
        />
      }
    >
      <Match when={entries().length > 0}>
        <Section purpose="sequence">
          <Show when={props.values.games.length > 1}>
            <Selection
              purpose="resource"
              accessibleName={t`Choose leaderboard game`}
              question={t`Choose a game`}
              value={current()?.id ?? ''}
              options={options()}
              change={choose}
              inputDataSet={{ testid: 'profile-leaderboard-game' }}
            />
          </Show>
          <BoardCaption
            board={current() ?? props.values}
            owner={props.ownerId ?? props.myId}
            viewer={props.myId}
            name={props.name}
          />
          <WinRanking entries={entries()} myId={props.myId} name={props.name} />
        </Section>
      </Match>
    </Switch>
  );
}

/** The wins earned by the person and each opponent in the matches they played together. */
export function ProfileMatchLeaderboardView(props: {
  readonly state: MatchLeaderboardState;
  readonly myId: string;
  readonly ownerId?: string | undefined;
  readonly name: (person: string) => JSX.Element;
  readonly onRetry: () => void;
  /** Where an empty board sends a person to play their first match. */
  readonly onFindMatch?: (() => void) | undefined;
}): JSX.Element {
  return (
    <GameInformation topic="standings">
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
            <SavedResultsCaption notice={state.notice} />
            <Standings
              values={state.values}
              myId={props.myId}
              ownerId={props.ownerId}
              name={props.name}
              onFindMatch={
                props.ownerId && props.ownerId !== props.myId
                  ? undefined
                  : props.onFindMatch
              }
            />
          </Section>
        ),
      })}
    </GameInformation>
  );
}

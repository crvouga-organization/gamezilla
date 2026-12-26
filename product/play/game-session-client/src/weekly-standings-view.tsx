import { t } from '@lingui/core/macro';
import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import type {
  GameSession,
  GameSessions,
} from '@product/game-session-shared/game-session-state';
import {
  GameListPage,
  GameListRow,
} from '@product/game-ui-client/game-result/completion';
import { GameListFilter } from '@product/game-ui-client/return-to-game';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import { standings, WEEK, weeklyResults, weekStart } from './weekly-standings';
import { WeeklySummary } from './weekly-summary';

export type WeeklyView = {
  tournament?: string;
  mineFor?: string | undefined;
  week?: number | undefined;
  person?: string;
  gameOnly?: boolean;
};
export function weeklyParent(view: WeeklyView) {
  return view.person ? { week: view.week, gameOnly: !!view.gameOnly } : null;
}
type Props = {
  sessions: GameSessions;
  view: WeeklyView;
  gameId: string;
  gameName: string;
  myId: string;
  identify: (fen: string) => string | undefined;
  name: (person: string) => JSX.Element;
  title: (fen: string) => string;
  choose: (view: WeeklyView | null) => void;
  open: (game: GameSession) => void;
};

function WeekControls(props: {
  weeks: readonly number[];
  current: number;
  change: (week: number) => void;
}) {
  const index = () => props.weeks.indexOf(props.current);
  const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return (
    <>
      <Narrative purpose="metadata" update="event">
        {date(props.current)} – {date(props.current + WEEK - 1)} UTC
      </Narrative>
      <Show when={props.weeks[index() + 1] !== undefined}>
        <Action
          purpose="support"
          scope="item"
          label={t`Previous active week`}
          run={() => props.change(props.weeks[index() + 1] ?? props.current)}
        />
      </Show>
      <Show when={index() > 0}>
        <Action
          purpose="support"
          scope="item"
          label={t`Newer week`}
          run={() => props.change(props.weeks[index() - 1] ?? props.current)}
        />
      </Show>
    </>
  );
}

function Ranking(props: {
  context: Props;
  players: ReturnType<typeof standings>;
}) {
  return (
    <Collection scope="sequence">
      <For
        each={props.players}
        fallback={
          <Narrative purpose="metadata">
            <Trans>
              No qualifying games yet. Play a friend in this space to enter.
            </Trans>
          </Narrative>
        }
      >
        {(player) => (
          <GameListRow
            title={
              <>
                #{player.rank} · {props.context.name(player.person)}
                <Show when={props.context.myId === player.person}>
                  {' '}
                  · <Trans>You</Trans>
                </Show>
              </>
            }
            description={
              <Plural
                value={player.results.length}
                one="# game"
                other="# games"
              />
            }
            value={
              <Plural value={player.points} one="# point" other="# points" />
            }
            testId="weekly-player"
            open={() =>
              props.context.choose({
                ...props.context.view,
                person: player.person,
              })
            }
          />
        )}
      </For>
    </Collection>
  );
}

function PlayerGames(props: {
  context: Props;
  player: ReturnType<typeof standings>[number];
}) {
  return (
    <>
      <WeeklySummary player={props.player} />
      <Collection scope="topic" title={props.context.name(props.player.person)}>
        <For each={props.player.results}>
          {(result) => (
            <ScoredGame
              result={result}
              person={props.player.person}
              context={props.context}
            />
          )}
        </For>
      </Collection>
    </>
  );
}
function Opponents(props: {
  game: GameSession;
  person: string;
  name: Props['name'];
}) {
  return (
    <For
      each={props.game.sides.filter(
        (s) => props.game[s].person !== props.person
      )}
    >
      {(side, i) => (
        <>
          {i() ? ', ' : ''}
          {props.name(props.game[side].person)}
        </>
      )}
    </For>
  );
}
function useWeeklyResults(props: Props) {
  const now = createDisplayTimedValue(weekStart, (week) => week + WEEK);
  const week = createMemo(() => props.view.week ?? now());
  const filter = createMemo(() =>
    props.view.gameOnly ? props.gameId : undefined
  );
  const results = createMemo(() => {
    const game = filter();
    return weeklyResults(props.sessions, (fen) => {
      const id = props.identify(fen);
      return !game || id === game ? id : undefined;
    });
  });
  const weeks = createMemo(() =>
    [...new Set([now(), week(), ...results().keys()])].sort((a, b) => b - a)
  );
  const players = createMemo(() => standings(results().get(week())));
  return { now, week, weeks, players };
}

function WeeklyRules() {
  return (
    <Details
      purpose="help"
      title={t`Scoring and rules`}
      toggleTestId="weekly-help"
    >
      <Narrative purpose="metadata">
        <Trans>
          Play friends in this space. Only the first qualifying result per game
          with the same players counts each week. Ratings stay unchanged.
        </Trans>
      </Narrative>
      <Narrative purpose="metadata" testId="weekly-rules">
        <Trans>
          Win 3 · Shared win 2 · Draw 1 · Loss 0. Weeks start Monday UTC. Select
          a player to see their games. Only saved games with confirmed human
          seats qualify. Cooperative games, bot substitutes and multiplayer
          withdrawals don’t count.
        </Trans>
      </Narrative>
    </Details>
  );
}

/** The weekly standings: players ranked for a chosen week, with earlier weeks one step back. */
export function WeeklyStandings(props: Props) {
  const { now, week, weeks, players } = useWeeklyResults(props);
  const selected = createMemo(() =>
    players().find((player) => player.person === props.view.person)
  );
  return (
    <GameListPage
      kind="standings"
      scope={JSON.stringify([
        props.gameId,
        week(),
        !!props.view.gameOnly,
        props.view.person,
      ])}
      title={<Trans>Weekly standings</Trans>}
      actions={<WeeklyRules />}
    >
      <Show
        when={selected()}
        fallback={
          <GameListFilter<'all' | 'game'>
            label={t`Filter by game`}
            testId="weekly-games"
            topics={[
              { value: 'all', label: t`All games` },
              { value: 'game', label: props.gameName },
            ]}
            current={props.view.gameOnly ? 'game' : 'all'}
            choose={(key) =>
              props.choose({ week: props.view.week, gameOnly: key === 'game' })
            }
          >
            {() => (
              <>
                <WeekControls
                  weeks={weeks()}
                  current={week()}
                  change={(week) =>
                    props.choose({
                      week: week === now() ? undefined : week,
                      gameOnly: !!props.view.gameOnly,
                    })
                  }
                />
                <Ranking context={props} players={players()} />
              </>
            )}
          </GameListFilter>
        }
      >
        {(player) => <PlayerGames context={props} player={player()} />}
      </Show>
    </GameListPage>
  );
}

function ScoredGame(props: {
  result: ReturnType<typeof standings>[number]['results'][number];
  person: string;
  context: Props;
}) {
  return (
    <GameListRow
      title={props.context.title(props.result.game.fen)}
      description={
        <Opponents
          game={props.result.game}
          person={props.person}
          name={props.context.name}
        />
      }
      value={
        <Plural value={props.result.points} one="# point" other="# points" />
      }
      testId="weekly-result"
      open={() => props.context.open(props.result.game)}
    />
  );
}

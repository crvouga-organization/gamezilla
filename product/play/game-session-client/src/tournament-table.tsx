import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { gameSessionWinners } from '@product/game-session-shared/game-session-outcome';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { GameListRow } from '@product/game-ui-client/game-result/completion';
import { UserUsername } from '@product/profile-client/user-username';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type { tournamentResults } from './weekly-standings';
export function Names(props: { players: readonly string[] }) {
  return (
    <For each={props.players}>
      {(person, i) => (
        <>
          {i() ? ' · ' : ''}
          <UserUsername profileId={person} withAt={false} />
        </>
      )}
    </For>
  );
}

function Result(props: { game: GameSession }) {
  return (
    <Show when={props.game.outcome !== 'draw'} fallback={<Trans>Draw</Trans>}>
      <Trans>Won by</Trans>{' '}
      <Names
        players={gameSessionWinners(props.game).map(
          (side) => props.game[side].person
        )}
      />
    </Show>
  );
}
type Scores = ReturnType<typeof tournamentResults>;
type Player = Scores['players'][number];
type TableProps = {
  filter?: { mine: boolean; change: (mine: boolean) => void };
  scores: Scores;
  arena?: boolean;
  expired?: boolean;
  live?: boolean;
  closed: boolean;
  pair: ((people: string[]) => void) | undefined;
  open: (g: GameSession) => void;
  me: string;
};
function arenaStatus(table: TableProps, completed: number) {
  if (table.closed) return t`Final standings`;
  if (
    !table.expired &&
    completed === table.scores.fixtures.length &&
    table.scores.players.some((p) => p.paused)
  )
    return t`Waiting for players to resume pairings`;
  if (!table.expired) return t`In progress`;
  return table.live ? t`Last game in progress` : t`Final standings`;
}

function Progress(page: { table: TableProps; completed: number }) {
  const props = page.table;
  return (
    <>
      <RoundProgress scores={props.scores} />
      <Narrative purpose="metadata" update="event" testId="tournament-status">
        {props.arena
          ? arenaStatus(props, page.completed)
          : props.scores.finished || props.expired
            ? t`Final standings`
            : props.closed
              ? t`Ended early`
              : t`In progress`}
        {' · '}
        <Show
          when={props.arena}
          fallback={
            <>
              {page.completed}/{props.scores.total}
            </>
          }
        >
          <Plural
            value={page.completed}
            one="# game played"
            other="# games played"
          />
        </Show>
      </Narrative>
    </>
  );
}

function Overview(props: {
  player: Player;
  pending: number;
  table: TableProps;
}) {
  const table = props.table;
  const closed = () => table.closed || table.expired;
  const arenaProgress = () => {
    if (closed()) return null;
    if (props.player.paused) return t`Pairings paused`;
    if (!props.pending) return t`Waiting for a turn`;
    return table.live ? t`Playing now` : t`Next game`;
  };
  const progress = () => {
    if (props.player.withdrawn) return t`Withdrawn`;
    if (table.arena) return arenaProgress();
    if (closed()) return t`${props.pending} unplayed`;
    if (table.scores.byes.includes(props.player.person))
      return table.scores.swiss
        ? t`Bye this round (+3)`
        : t`Bye this round (0)`;
    if (table.scores.swiss) return t`${props.pending} to play this round`;
    return t`${props.pending} to play`;
  };
  return (
    <Narrative purpose="metadata" update="event" testId="tournament-my-summary">
      <Plural value={props.player.points} one="# point" other="# points" />
      {' · '}
      <Trans>{props.player.results.length} played</Trans>
      <Show when={progress()}>
        {(label) => (
          <>
            {' · '}
            {label()}
          </>
        )}
      </Show>
    </Narrative>
  );
}

function thisRound(scores: Scores, fixture: Scores['fixtures'][number]) {
  return fixture.round === undefined || fixture.round === scores.round;
}

function useFixtures(props: TableProps) {
  const [filter, setFilter] = createSignal<string>();
  const entrant = createMemo(() =>
    props.scores.players.find((p) => p.person === props.me)
  );
  const canFilter = () => props.scores.fixtures.length > 1 && !!entrant();
  const mine = () =>
    canFilter() && (props.filter?.mine ?? filter() === props.me)
      ? entrant()
      : undefined;
  const fixtures = createMemo(() => {
    const player = mine();
    const pending: Scores['fixtures'] = [];
    const games: GameSession[] = [];
    let completed = 0;
    for (const fixture of props.scores.fixtures) {
      if (fixture.game) completed++;
      if (player && !fixture.people.includes(player.person)) continue;
      if (fixture.game) games.push(fixture.game);
      else pending.push(fixture);
    }
    return { completed, pending, games };
  });
  const next = () =>
    props.pair && !props.live && !props.expired && !props.closed
      ? fixtures().pending.find((f) => thisRound(props.scores, f))
      : undefined;
  return { setFilter, canFilter, mine, fixtures, next };
}

export function TournamentTable(props: TableProps) {
  const { setFilter, canFilter, mine, fixtures, next } = useFixtures(props);
  return (
    <>
      <Progress table={props} completed={fixtures().completed} />
      <Show when={next()} keyed>
        {(fixture) => (
          <Action
            purpose="primary"
            scope="step"
            task="play"
            label={
              <>
                <Trans>Invite players</Trans> ·{' '}
                <Names players={fixture.people} />{' '}
                <Show when={mine()}> · {seatLabel(props, fixture.people)}</Show>
              </>
            }
            dataSet={{ testid: 'tournament-pairing' }}
            run={() => props.pair?.(fixture.people)}
          />
        )}
      </Show>
      <Rankings table={props} />
      <Show when={canFilter()}>
        <Choice
          purpose="mode"
          accessibleName={t`Tournament games`}
          value={mine() ? 'mine' : 'all'}
          change={(key) =>
            props.filter
              ? props.filter.change(key === 'mine')
              : setFilter(key === 'mine' ? props.me : undefined)
          }
          options={[
            { key: 'all', label: t`All games`, testid: 'tournament-all-games' },
            { key: 'mine', label: t`My games`, testid: 'tournament-my-games' },
          ]}
        />
      </Show>
      <Show when={mine()}>
        {(player) => (
          <Overview
            player={player()}
            pending={fixtures().pending.length}
            table={props}
          />
        )}
      </Show>
      <Upcoming
        table={props}
        remaining={next() ? fixtures().pending.slice(1) : fixtures().pending}
        personal={!!mine()}
      />
      <Completed games={fixtures().games} player={mine()} open={props.open} />
    </>
  );
}

function Completed(props: {
  games: GameSession[];
  player: Player | undefined;
  open: TableProps['open'];
}) {
  const personal = createMemo(() => {
    const player = props.player;
    if (!player) return;
    return new Map(
      player.results.map(({ game, points }) => {
        const seat =
          game.sides.findIndex((side) => game[side].person === player.person) +
          1;
        return [game, { seat, points }];
      })
    );
  });
  return (
    <Show when={props.games.length}>
      <Collection scope="topic" title={t`Review results`}>
        <For each={props.games}>
          {(game) => (
            <GameListRow
              title={
                <Names players={game.sides.map((side) => game[side].person)} />
              }
              description={<Result game={game} />}
              value={<GamePoints result={personal()?.get(game)} />}
              testId="tournament-fixture"
              open={() => props.open(game)}
            />
          )}
        </For>
      </Collection>
    </Show>
  );
}

function GamePoints(props: {
  result: { seat: number; points: number } | undefined;
}) {
  return (
    <Show when={props.result}>
      {(result) => (
        <>
          <Trans>Seat {result().seat}</Trans>
          {' · '}
          <Plural value={result().points} one="# point" other="# points" />
        </>
      )}
    </Show>
  );
}

function RoundProgress(props: { scores: Scores }) {
  return (
    <Show when={props.scores.round}>
      <Narrative purpose="metadata" update="event" testId="tournament-round">
        <Trans>
          Round {props.scores.round} of {props.scores.roundCount}
        </Trans>
        <Show when={props.scores.byes.length}>
          {' · '}
          {props.scores.swiss ? t`Bye (+3)` : t`Bye (0)`}{' '}
          <Names players={props.scores.byes} />
        </Show>
      </Narrative>
    </Show>
  );
}

function seatLabel(table: TableProps, people: string[]) {
  const n = people.indexOf(table.me) + 1;
  return table.scores.swiss ? t`Seat ${n}` : t`Listed seat ${n}`;
}

function Upcoming(page: {
  table: TableProps;
  remaining: Scores['fixtures'];
  personal: boolean;
}) {
  const props = page.table;
  const seat = (people: string[]) =>
    page.personal ? seatLabel(props, people) : undefined;
  return (
    <Show
      when={
        page.remaining.length && !(props.arena && (props.expired || props.live))
      }
    >
      <Collection
        scope="topic"
        title={
          props.arena
            ? t`Next game`
            : props.closed
              ? t`Unplayed`
              : t`Still to play`
        }
      >
        <For each={page.remaining}>
          {(fixture) => (
            <Show
              when={props.pair && thisRound(props.scores, fixture)}
              fallback={
                <Entry
                  behavior="read"
                  description={
                    fixture.round ? t`Round ${fixture.round}` : undefined
                  }
                  title={<Names players={fixture.people} />}
                  value={seat(fixture.people)}
                  dataSet={{ testid: 'tournament-pairing' }}
                />
              }
            >
              <Entry
                behavior="open"
                title={<Names players={fixture.people} />}
                value={seat(fixture.people)}
                description={<Trans>Invite players and set up game</Trans>}
                dataSet={{ testid: 'tournament-pairing' }}
                run={() => props.pair?.(fixture.people)}
              />
            </Show>
          )}
        </For>
      </Collection>
    </Show>
  );
}

function Rankings(page: { table: TableProps }) {
  const props = page.table;
  return (
    <Collection scope="sequence">
      <For each={props.scores.players}>
        {(player) => (
          <GameListRow
            title={
              <>
                #{player.rank} · <Names players={[player.person]} />
                {player.person === props.me ? ' · ' + t`You` : ''}
                <Show when={player.paused && !props.expired}>
                  {' · '}
                  <Trans>Pairings paused</Trans>
                </Show>
                <Show when={player.withdrawn}>
                  {' · '}
                  <Trans>Withdrawn</Trans>
                </Show>
              </>
            }
            description={
              <>
                <Plural
                  value={player.results.length}
                  one="# game"
                  other="# games"
                />
                <Show when={player.byes}>
                  {' · '}
                  <Plural value={player.byes} one="# bye" other="# byes" />
                </Show>
              </>
            }
            value={
              <Plural value={player.points} one="# point" other="# points" />
            }
            testId="tournament-standing"
          />
        )}
      </For>
    </Collection>
  );
}

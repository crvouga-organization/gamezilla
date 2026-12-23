import { gameSessionWinners } from '@libs/game-session-shared-ts/game-session-outcome';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import { UserUsername } from '@libs/profile-client-ts/user-username';
import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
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
  return (
    <>
      <RoundProgress scores={page.table.scores} />
      <Narrative purpose="metadata" update="event" testId="tournament-status">
        {page.table.arena
          ? arenaStatus(page.table, page.completed)
          : page.table.scores.finished
            ? t`Final standings`
            : page.table.closed
              ? t`Ended early`
              : t`In progress`}
        {' · '}
        <Show
          when={page.table.arena}
          fallback={
            <>
              {page.completed}/{page.table.scores.total}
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
  const closed = () => props.table.closed || props.table.expired;
  const arenaProgress = () => {
    if (props.player.withdrawn) return t`Withdrawn`;
    if (closed()) return null;
    if (props.player.paused) return t`Pairings paused`;
    if (!props.pending) return t`Waiting for a turn`;
    return props.table.live ? t`Playing now` : t`Next game`;
  };
  const progress = () => {
    if (props.table.arena) return arenaProgress();
    if (props.table.scores.byes.includes(props.player.person))
      return t`Bye this round (+3)`;
    if (closed()) return t`${props.pending} unplayed`;
    if (props.table.scores.round) return t`${props.pending} to play this round`;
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

export function TournamentTable(props: TableProps) {
  const [filter, setFilter] = createSignal<string>();
  const entrant = createMemo(() =>
    props.scores.players.find((p) => p.person === props.me)
  );
  const canFilter = () => props.scores.fixtures.length > 1 && !!entrant();
  const mine = () =>
    canFilter() && filter() === props.me ? entrant() : undefined;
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
  return (
    <>
      <Progress table={props} completed={fixtures().completed} />
      <Rankings table={props} />
      <Show when={canFilter()}>
        <Choice
          purpose="mode"
          accessibleName={t`Tournament games`}
          value={mine() ? 'mine' : 'all'}
          change={(key) => setFilter(key === 'mine' ? props.me : undefined)}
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
        remaining={fixtures().pending}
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
            <Entry
              behavior="open"
              title={
                <Names players={game.sides.map((side) => game[side].person)} />
              }
              description={<Result game={game} />}
              valueKind="details"
              value={<GamePoints result={personal()?.get(game)} />}
              dataSet={{ testid: 'tournament-fixture' }}
              run={() => props.open(game)}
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
        <Trans>Round {props.scores.round} of 3</Trans>
        <Show when={props.scores.byes.length}>
          {' · '}
          <Trans>Bye (+3)</Trans> <Names players={props.scores.byes} />
        </Show>
      </Narrative>
    </Show>
  );
}

function Upcoming(page: {
  table: TableProps;
  remaining: Scores['fixtures'];
  personal: boolean;
}) {
  const seat = (people: string[]) => {
    const n = people.indexOf(page.table.me) + 1;
    if (!page.personal) return undefined;
    return page.table.scores.round ? t`Seat ${n}` : t`Listed seat ${n}`;
  };
  return (
    <Show
      when={
        page.remaining.length > 0 &&
        !(
          Boolean(page.table.arena) &&
          (Boolean(page.table.expired) || Boolean(page.table.live))
        )
      }
    >
      <Collection
        scope="topic"
        title={
          page.table.arena
            ? t`Next game`
            : page.table.closed
              ? t`Unplayed`
              : t`Still to play`
        }
      >
        <For each={page.remaining}>
          {(fixture) => (
            <Show
              when={page.table.pair}
              fallback={
                <Entry
                  behavior="read"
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
                run={() => page.table.pair?.(fixture.people)}
              />
            </Show>
          )}
        </For>
      </Collection>
    </Show>
  );
}

function Rankings(page: { table: TableProps }) {
  return (
    <Collection scope="sequence">
      <For each={page.table.scores.players}>
        {(player) => (
          <Entry
            behavior="read"
            title={
              <>
                #{player.rank} · <Names players={[player.person]} />
                {player.person === page.table.me ? ' · ' + t`You` : ''}
                <Show when={player.paused && !page.table.expired}>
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
            dataSet={{ testid: 'tournament-standing' }}
          />
        )}
      </For>
    </Collection>
  );
}

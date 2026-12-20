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
function arenaStatus(table: TableProps) {
  if (table.closed) return t`Final standings`;
  if (
    !table.expired &&
    !table.scores.fixtures.some((f) => !f.game) &&
    table.scores.players.some((p) => p.paused)
  )
    return t`Waiting for players to resume pairings`;
  if (!table.expired) return t`In progress`;
  return table.live ? t`Last game in progress` : t`Final standings`;
}

export function TournamentTable(props: TableProps) {
  const completed = () => props.scores.fixtures.filter((f) => f.game).length;
  return (
    <>
      <RoundProgress scores={props.scores} />
      <Narrative purpose="metadata" update="event" testId="tournament-status">
        {props.arena
          ? arenaStatus(props)
          : props.scores.finished
            ? t`Final standings`
            : props.closed
              ? t`Ended early`
              : t`In progress`}
        {' · '}
        <Show
          when={props.arena}
          fallback={
            <>
              {completed()}/{props.scores.total}
            </>
          }
        >
          <Plural
            value={completed()}
            one="# game played"
            other="# games played"
          />
        </Show>
      </Narrative>
      <Rankings table={props} />
      <Fixtures table={props} />
    </>
  );
}

function Overview(props: {
  player: Player;
  pending: number;
  arena: boolean;
  live: boolean;
  closed: boolean;
  scores: Scores;
}) {
  const arenaProgress = () => {
    if (props.player.withdrawn) return t`Withdrawn`;
    if (props.closed) return null;
    if (props.player.paused) return t`Pairings paused`;
    if (!props.pending) return t`Waiting for a turn`;
    return props.live ? t`Playing now` : t`Next game`;
  };
  const progress = () => {
    if (props.arena) return arenaProgress();
    if (props.scores.byes.includes(props.player.person))
      return t`Bye this round (+3)`;
    if (props.closed) return t`${props.pending} unplayed`;
    if (props.scores.round) return t`${props.pending} to play this round`;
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

function Fixtures(page: { table: TableProps }) {
  const props = page.table;
  const [filter, setFilter] = createSignal<string>();
  const entrant = createMemo(() =>
    props.scores.players.find((p) => p.person === props.me)
  );
  const canFilter = () => props.scores.fixtures.length > 1 && !!entrant();
  const mine = () =>
    canFilter() && filter() === props.me ? entrant() : undefined;
  const fixtures = createMemo(() =>
    mine()
      ? props.scores.fixtures.filter((f) => f.people.includes(props.me))
      : props.scores.fixtures
  );
  const pending = createMemo(() => fixtures().filter((f) => !f.game));
  const games = createMemo(() => fixtures().flatMap((f) => f.game ?? []));
  return (
    <>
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
            pending={pending().length}
            arena={!!props.arena}
            live={!!props.live}
            closed={props.closed || !!props.expired}
            scores={props.scores}
          />
        )}
      </Show>
      <Upcoming table={props} remaining={pending()} personal={!!mine()} />
      <Completed games={games()} player={mine()} open={props.open} />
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
  const props = page.table;
  const seat = (people: string[]) => {
    const n = people.indexOf(props.me) + 1;
    if (!page.personal) return undefined;
    return props.scores.round ? t`Seat ${n}` : t`Listed seat ${n}`;
  };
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
              when={props.pair}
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
          <Entry
            behavior="read"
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
            dataSet={{ testid: 'tournament-standing' }}
          />
        )}
      </For>
    </Collection>
  );
}

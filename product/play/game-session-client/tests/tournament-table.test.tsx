import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { TournamentTable } from '@product/game-session-client/tournament-table';
import { tournamentResults } from '@product/game-session-client/weekly-standings';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import type { Tournament } from '@product/game-session-shared/space-tournament';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { renderPendingFrame } from './frame-pending-status-fixture';

afterEach(cleanup);

const cup: Tournament = {
  id: 'cup',
  game: 'race',
  players: ['alice', 'bob', 'cat', 'dan', 'eve'],
  seats: 2,
  first: 0,
  limit: null,
  createdAt: 1,
};

function play(id: string, people: string[], outcome = 'draw'): GameSession {
  const creator = present(people[0], 'first seat');
  return {
    ...newGameSession({ id, creator, position: cup.game }),
    black: { kind: 'person', person: present(people[1], 'second seat') },
    status: 'completed',
    tournamentId: cup.id,
    startedAt: 2,
    endedAt: 3,
    outcome,
  };
}

function scores(event: Tournament, history: GameSession[] = []) {
  return tournamentResults(event, { current: null, history }, (fen) => fen);
}

function mount(event: Tournament, me: string, history: GameSession[] = []) {
  const [table, update] = createSignal(scores(event, history));
  const paired: string[][] = [];
  const opened: GameSession[] = [];
  renderPendingFrame(() => (
    <TournamentTable
      me={me}
      scores={table()}
      arena={event.format === 'arena'}
      closed={event.limit !== null}
      pair={
        event.limit === null ? (players) => paired.push(players) : undefined
      }
      open={(game) => opened.push(game)}
    />
  ));
  return { paired, opened, table, update };
}

const rows = (id: string) => screen.queryAllByTestId('tournament-' + id);
const summary = () => screen.getByTestId('tournament-my-summary').textContent;
const rankings = () => rows('standing').map((row) => row.textContent);
function click(id: string) {
  fireEvent.click(screen.getByTestId('tournament-' + id));
  flush();
}

test('my games preserves all ranks and uses the played seat for a swapped round robin game', () => {
  const myGame = play('swapped', ['bob', 'alice'], 'black wins on time');
  const other = play('elsewhere', ['cat', 'dan']);
  const { paired, opened, table } = mount(cup, 'alice', [myGame, other]);
  const ranks = rankings();
  expect(ranks).toHaveLength(5);
  expect(rows('pairing')).toHaveLength(8);
  click('my-games');
  expect(rankings()).toEqual(ranks);
  expect(screen.getByTestId('tournament-status').textContent).toContain('2/10');
  expect(summary()).toBe('3 points · 1 played · 3 to play');
  expect(rows('fixture')).toHaveLength(1);
  expect(rows('fixture')[0]?.textContent).toContain('Seat 2 · 3 points');
  click('fixture');
  expect(opened).toEqual([myGame]);
  const mine = table().fixtures.filter(
    (f) => !f.game && f.people.includes('alice')
  );
  expect(rows('pairing')).toHaveLength(3);
  for (const [i, row] of rows('pairing').entries()) {
    const fixture = present(mine[i], 'scheduled matchup');
    expect(row.textContent).toContain(
      'Listed seat ' + (fixture.people.indexOf('alice') + 1)
    );
    fireEvent.click(row);
  }
  expect(paired).toEqual(
    mine.filter((f) => f.round === table().round).map((f) => f.people)
  );
  click('all-games');
  expect(rows('fixture')).toHaveLength(2);
  expect(rows('pairing')).toHaveLength(8);
  expect(rows('my-summary')).toHaveLength(0);
  expect(rankings()).toEqual(ranks);
});

test('personal results follow fixture order and include zero-point losses after a refresh', () => {
  const loss = play('loss', ['alice', 'cat'], 'black wins on time');
  const win = play('win', ['bob', 'alice'], 'black wins on time');
  const { update } = mount(cup, 'alice', [loss]);
  click('my-games');
  expect(rows('fixture')[0]?.textContent).toContain('Seat 1 · 0 points');
  update(scores(cup, [loss, win]));
  flush();
  const games = rows('fixture');
  expect(games).toHaveLength(2);
  expect(games[0]?.textContent).toContain('Seat 2 · 3 points');
  expect(games[1]?.textContent).toContain('Seat 1 · 0 points');
  click('all-games');
  for (const row of rows('fixture'))
    expect(row.textContent).not.toContain('Seat');
});

test('a Swiss bye scores without a fixture and the next pairing only appears once drawn', () => {
  const event: Tournament = { ...cup, format: 'swiss' };
  const first = scores(event);
  const me = present(first.byes[0], 'first bye');
  const { update } = mount(event, me);
  click('my-games');
  expect(summary()).toBe('3 points · 0 played · Bye this round (+3)');
  expect(rows('pairing')).toHaveLength(0);
  expect(rows('fixture')).toHaveLength(0);
  const games = first.fixtures.map((f, i) => play(String(i), f.people));
  update(scores(event, games.slice(0, 1)));
  flush();
  expect(rows('pairing')).toHaveLength(0);
  const second = scores(event, games);
  update(second);
  flush();
  expect(rows('pairing')).toHaveLength(1);
  expect(summary()).toBe('3 points · 0 played · 1 to play this round');
  const next = present(
    second.fixtures.find((f) => f.people.includes(me)),
    'second pairing'
  );
  expect(rows('pairing')[0]?.textContent).toContain(
    'Seat ' + (next.people.indexOf(me) + 1)
  );
  update(scores(event, [...games, play('new', next.people)]));
  flush();
  expect(summary()).toBe('4 points · 1 played · 0 to play this round');
  expect(rows('pairing')).toHaveLength(0);
  expect(rows('fixture')).toHaveLength(1);
  expect(rows('fixture')[0]?.textContent).toContain('1 point');
});

test('spectators get all games without a personal filter', () => {
  mount(cup, 'watcher');
  expect(rows('my-games')).toHaveLength(0);
  expect(rows('pairing')).toHaveLength(10);
});

test('a four-seat shared win shows the awarded points and retains the full pairing order', () => {
  const game: GameSession = {
    ...play('team', ['alice', 'bob'], 'white and red win by score'),
    sides: ['white', 'black', 'red', 'blue'],
    red: { kind: 'person', person: 'cat' },
    blue: { kind: 'person', person: 'dan' },
  };
  const { paired, table } = mount({ ...cup, seats: 4 }, 'cat', [game]);
  click('my-games');
  expect(summary()).toBe('2 points · 1 played · 3 to play');
  expect(rows('fixture')[0]?.textContent).toContain('Seat 3 · 2 points');
  for (const row of rows('pairing')) fireEvent.click(row);
  expect(paired).toEqual(
    table()
      .fixtures.filter(
        (f) => !f.game && f.round === table().round && f.people.includes('cat')
      )
      .map((f) => f.people)
  );
});

test('closed tournaments label unplayed games and retain replays', () => {
  const draw = play('first', ['alice', 'bob']);
  const { opened } = mount({ ...cup, limit: 1 }, 'bob', [draw]);
  click('my-games');
  expect(summary()).toBe('1 point · 1 played · 3 unplayed');
  expect(screen.queryByText('Invite players and set up game')).toBeNull();
  click('fixture');
  expect(opened).toEqual([draw]);
});

test('paused entrants stay ranked and a short table waits for their return', () => {
  const arena = { ...cup, format: 'arena' as const, players: ['alice', 'bob'] };
  const { update } = mount(
    { ...arena, pauses: [{ person: 'bob', first: 0, limit: null }] },
    'alice'
  );
  expect(rankings().join(' ')).toContain('Pairings paused');
  const status = () => screen.getByTestId('tournament-status').textContent;
  expect(status()).toContain('Waiting for players to resume pairings');
  expect(rows('pairing')).toHaveLength(0);
  update(scores(arena));
  flush();
  expect(rankings().join(' ')).not.toContain('Pairings paused');
  expect(status()).toContain('In progress');
  expect(rows('pairing')).toHaveLength(1);
});

test('the first available invitation appears once before the standings', () => {
  const { paired, table } = mount(cup, 'alice');
  const invitations = rows('pairing');
  expect(invitations).toHaveLength(table().fixtures.length);
  const first = present(invitations[0], 'next pairing');
  expect(first).toHaveAttribute('data-face', 'primary');
  expect(
    invitations
      .slice(1)
      .some((row) => row.getAttribute('data-face') === 'primary')
  ).toBe(false);
  fireEvent.click(first);
  expect(paired).toEqual([present(table().fixtures[0], 'first game').people]);
});

test('returning from a result keeps the route’s My games selection', () => {
  const [mine, change] = createSignal(false);
  const [review, select] = createSignal<GameSession>();
  const games = [play('mine', ['alice', 'bob']), play('other', ['cat', 'dan'])];
  const table = scores(cup, games);
  renderPendingFrame(() => (
    <Show when={!review()}>
      <TournamentTable
        me="alice"
        scores={table}
        filter={{ mine: mine(), change }}
        closed={false}
        pair={undefined}
        open={select}
      />
    </Show>
  ));
  click('my-games');
  click('fixture');
  expect(review()?.id).toBe('mine');
  expect(rows('fixture')).toHaveLength(0);
  select(undefined);
  flush();
  expect(rows('fixture')).toHaveLength(1);
  expect(summary()).toContain('1 played');
  click('all-games');
  expect(rows('fixture')).toHaveLength(2);
});

test('round robin shows a zero-point bye and makes later games read-only even under My games', () => {
  const event = { ...cup, players: cup.players.slice(0, 3) };
  const { paired, update } = mount(event, 'cat');
  expect(screen.getByTestId('tournament-round')).toHaveTextContent(
    'Round 1 of 3 · Bye (0)'
  );
  click('my-games');
  expect(summary()).toContain('0 points · 0 played · Bye this round (0)');
  for (const row of rows('pairing')) fireEvent.click(row);
  expect(paired).toEqual([]);
  expect(rows('pairing')[0]).toHaveTextContent('Round 2');
  update(scores(event, [play('first', ['alice', 'bob'])]));
  flush();
  expect(screen.getByTestId('tournament-round')).toHaveTextContent(
    'Round 2 of 3'
  );
  for (const row of rows('pairing')) fireEvent.click(row);
  expect(paired).toHaveLength(1);
  expect(paired[0]?.toSorted()).toEqual(['alice', 'cat']);
});

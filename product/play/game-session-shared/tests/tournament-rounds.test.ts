import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { tournamentResults } from '../src/competition-results';
import {
  ChangeGameSession,
  GameSessionsChanged,
} from '../src/game-session-commands';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '../src/game-session-state';
import {
  ChangeTournament,
  type Tournament,
  TournamentsAttr,
  tournamentForPairing,
  tournamentRevision,
} from '../src/space-tournament';
import { withdrawEntrant } from '../src/tournament-withdrawal';
import { rules } from './reference-game';
import { tournamentRoom } from './tournament-room';

const cup: Tournament = {
  id: 'cup',
  game: rules.id,
  players: ['alice', 'bob', 'carol'],
  seats: 2,
  first: 0,
  limit: null,
  createdAt: 0,
};
const games = createTurnGames([{ rules, capabilities: { 'vs-human': {} } }]);
const win: GameSession = {
  ...newGameSession({
    id: 'first',
    creator: 'alice',
    position: rules.initial(),
  }),
  black: { kind: 'person', person: 'bob' },
  startedAt: 1,
  endedAt: 2,
  tournamentId: cup.id,
  status: 'completed',
  outcome: 'white wins on time',
};

function scores(entry: Tournament, history: GameSession[] = []) {
  return tournamentResults(entry, { history, current: null }, () => rules.id);
}

test('Given three friends, when round robin starts, then Carol sits out for zero points and cannot be invited yet', () => {
  const state = {
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(
        cup.players.map((p) => [p, { joinedAt: '2026-12-30' }])
      )
    ),
    ...TournamentsAttr([cup]),
  };
  const pair = (opponent: string) =>
    tournamentForPairing(state, { identity: 'alice', ts: 1 }, games, {
      operation: 'pair',
      id: cup.id,
      players: ['alice', opponent],
      previous: null,
    });
  expect(pair('bob')).toEqual(cup);
  expect(pair('carol')).toBeNull();
  expect(scores(cup)).toMatchObject({
    round: 1,
    roundCount: 3,
    byes: ['carol'],
  });
  expect(scores(cup).players.map((p) => p.points)).toEqual([0, 0, 0]);
});

test('Given Alice beat Bob, when Bob leaves, then Alice keeps the win and the archive skips only his unplayed games', () => {
  const entry = { ...cup, withdrawals: [{ person: 'bob', first: 1 }] };
  const next = scores(entry, [win]);
  expect(next).toMatchObject({ round: 2, roundCount: 2 });
  expect(next.fixtures).toHaveLength(2);
  expect(next.fixtures[1]?.people.toSorted()).toEqual(['alice', 'carol']);
  expect(next.players.find((p) => p.person === 'bob')).toMatchObject({
    points: 0,
    withdrawn: true,
    results: [{ game: win, points: 0 }],
  });
  const last = { ...win, id: 'last', black: { ...win.black, person: 'carol' } };
  const final = scores(entry, [win, last]);
  expect(final.finished).toBe(true);
  expect(final.players.map((p) => [p.points, p.rank])).toEqual([
    [6, 1],
    [0, 2],
    [0, 2],
  ]);
  expect(
    scores({ ...entry, limit: 2 }, [win, last, { ...win, id: 'later' }])
  ).toEqual(final);
});

test('Given a Swiss draw and a bye, when Dave withdraws, then his table scores zero and the other four play on', () => {
  const entry: Tournament = {
    ...cup,
    format: 'swiss',
    players: [...cup.players, 'dave', 'eve'],
    first: 1,
    withdrawals: [{ person: 'dave', first: 2 }],
  };
  const draw = { ...win, outcome: 'draw' };
  const next = scores(entry, [{ ...win, id: 'prior' }, draw]);
  expect(next.round).toBe(2);
  expect(next.players.map((p) => [p.person, p.points, p.rank])).toEqual([
    ['eve', 3, 1],
    ['alice', 1, 2],
    ['bob', 1, 2],
    ['carol', 0, 4],
    ['dave', 0, 4],
  ]);
  const pending = next.fixtures.filter((f) => !f.game);
  expect(pending.flatMap((f) => f.people).sort()).toEqual([
    'alice',
    'bob',
    'carol',
    'eve',
  ]);
  expect(
    pending.some((f) => f.people.includes('alice') && f.people.includes('bob'))
  ).toBe(false);
});

test('Given the last Swiss game, when Dave leaves, then he concedes and keeps only a bye already awarded', () => {
  const entry: Tournament = {
    ...cup,
    format: 'swiss',
    players: [...cup.players, 'dave', 'eve'],
  };
  const draw = { ...win, outcome: 'draw' };
  const last: GameSession = {
    ...win,
    id: 'second',
    white: { ...win.white, person: 'carol' },
    black: { ...win.black, person: 'dave' },
    outcome: 'white wins by resignation',
  };
  const state = GameSessionsAttr({
    history: [draw],
    current: { ...last, status: 'active', outcome: '', endedAt: null },
  });
  const departure = present(
    withdrawEntrant(state, entry, { identity: 'dave', ts: 2 }, games),
    'withdrawal'
  );
  const next = scores(departure, [draw, last]);
  expect(next.players.find((p) => p.person === 'dave')).toMatchObject({
    points: 0,
    byes: 0,
    withdrawn: true,
  });
  expect(next.players.find((p) => p.person === 'carol')?.points).toBe(3);
  expect(next.round).toBe(2);
  expect(next.byes).toEqual([]);
  expect(next.fixtures.filter((f) => !f.game)).toHaveLength(2);

  const later = present(
    withdrawEntrant(
      GameSessionsAttr({ history: [draw], current: last }),
      entry,
      { identity: 'dave', ts: 3 },
      games
    ),
    'later departure'
  );
  expect(
    scores(later, [draw, last]).players.find((p) => p.person === 'dave')
  ).toMatchObject({ points: 3, byes: 1, withdrawn: true });
});

function rejectForgedResults(
  room: ReturnType<typeof tournamentRoom>['room'],
  started: Tournament
) {
  const id = started.id;
  const game = room.current();
  const forged = {
    ...game,
    status: 'completed' as const,
    endedAt: 1,
    outcome: 'black wins on time',
  };
  const before = room.state();
  for (const message of [
    {
      type: ChangeTournament.type,
      payload: { operation: 'score', id, points: 99 },
    },
    {
      type: ChangeTournament.type,
      payload: {
        operation: 'withdraw',
        id,
        expected: tournamentRevision(started),
        person: 'alice',
      },
    },
    {
      type: ChangeGameSession.type,
      payload: {
        operation: 'resign',
        gameId: game.id,
        revision: game.revision,
        outcome: forged.outcome,
      },
    },
  ]) {
    expect(() => room.deliver('bob', message)).toThrow(
      'invalid payload for routed message'
    );
    expect(room.state()).toBe(before);
  }
  const replacement = GameSessionsChanged({
    games: { history: [], current: forged },
    commandId: 'fake',
    reason: '',
  });
  expect(room.deliver('bob', replacement).ok).toBe(false);
  expect(room.state()).toBe(before);
}

test('Given a live game, when Bob submits a score or a forged event, then only the server-settled game changes the standings', () => {
  const { room, register, change, refused } = tournamentRoom();
  const lobby = register();
  const started = change('alice', {
    operation: 'start',
    id: lobby.id,
    expected: tournamentRevision(lobby),
  });
  const id = started.id;
  const withdrawal = {
    operation: 'withdraw',
    id,
    expected: tournamentRevision(started),
  } as const;
  room.fill();
  expect(room.send('alice', { operation: 'start' }).ok).toBe(true);
  rejectForgedResults(room, started);
  refused('bob', withdrawal);
  const table = () =>
    tournamentResults(
      present(TournamentsAttr.from(room.state())[0], 'event'),
      GameSessionsAttr.from(room.state()),
      () => lobby.game
    );
  expect(table().players.every((p) => !p.points)).toBe(true);
  for (const [ply, person] of [
    'alice',
    'bob',
    'carol',
    'dave',
    'alice',
  ].entries())
    expect(
      room.send(person, { operation: 'move', uci: 'advance', ply }).ok
    ).toBe(true);
  expect(table().players[0]).toMatchObject({ person: 'alice', points: 3 });
  refused('bob', withdrawal);
});

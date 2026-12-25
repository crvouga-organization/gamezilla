import { expect, test } from 'bun:test';
import {
  createTurnGames,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import {
  competitiveGame,
  tournamentResults,
} from '@product/game-session-client/weekly-standings';
import {
  type HarnessGame,
  isTurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { recordedLine } from '@product/game-session-harness/played-rules';
import { gameSessionOutcome } from '@product/game-session-shared/game-session-outcome';
import {
  finishGameSession,
  playGameSessionChoice,
  playGameSessionMove,
} from '@product/game-session-shared/game-session-play';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import {
  handleTournament,
  type Tournament,
  TournamentChanged,
  type TournamentRequest,
  TournamentsAttr,
  tournamentForPairing,
  tournamentRevision,
  tournamentStart,
} from '@product/game-session-shared/space-tournament';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { present } from './present-value';

const games = createTurnGames(HARNESS_GAMES.map((g) => g.shared.registration));
const identify = (fen: string) => competitiveGame(games, fen);
const members = [
  'alice',
  'bob',
  'carol',
  'dan',
  'eve',
  'frank',
  'gia',
  'hank',
  'ivy',
];
const seats = SpaceMembersRoomAttr.seats(
  Object.fromEntries(
    members.map((person) => [person, { joinedAt: '2026-01-01' }])
  )
);

function register(game: string, count: number) {
  let entries: Tournament[] = [];
  function change(
    identity: string,
    request: Exclude<TournamentRequest, { operation: 'pair' }>,
    restricted = false
  ) {
    const state = {
      ...seats,
      ...TournamentsAttr(entries),
      ...SpaceMembersRoomAttr.restrictions(
        restricted ? [['alice', 'bob']] : []
      ),
    };
    const result = handleTournament(
      state,
      {
        identity,
        commandId: 'swiss-' + game,
        ts: 0,
        authority: true,
        random: () => 0,
      },
      request,
      games
    );
    if (!result.ok) return null;
    const entry = present(
      result.events.find(TournamentChanged.is),
      'change'
    ).payload;
    entries = [entry];
    return entry;
  }
  let cup = present(
    change('alice', { operation: 'create', game, format: 'swiss' }),
    'cup'
  );
  expect(cup.format).toBe('swiss');
  expect(cup.seats).toBe(gameSides(games.byId(game)).length);
  const join = { operation: 'join', id: cup.id } as const;
  const start = (restricted = false) =>
    change(
      'alice',
      { operation: 'start', id: cup.id, expected: tournamentRevision(cup) },
      restricted
    );
  expect(change('bob', join, true)).toBeNull();
  for (const person of members.slice(1, count)) {
    if (cup.players.length === 2 * cup.seats - 1) expect(start()).toBeNull();
    cup = present(change(person, join), 'joined');
  }
  if (count === 8) expect(change('ivy', join)).toBeNull();
  expect(start(true)).toBeNull();
  const started = present(start(), 'started Swiss tournament');
  expect(started.players).toEqual(members.slice(0, count));
  expect(started.first).toBe(0);
  return started;
}

function startGame(
  cup: Tournament,
  people: string[],
  history: GameSession[],
  position: string
) {
  const current = newGameSession({
    id: 'game-' + history.length,
    creator: present(people[0], 'first player'),
    position,
    sides: gameSides(games.byId(cup.game)),
  });
  for (const [index, side] of current.sides.entries()) {
    current[side] = { kind: 'person', person: present(people[index], side) };
    current.ready.push(side);
  }
  const state = {
    ...seats,
    ...TournamentsAttr([cup]),
  };
  const stamped = tournamentStart(
    { ...state, ...GameSessionsAttr({ current, history }) },
    current,
    games
  );
  const pair = {
    operation: 'pair',
    id: cup.id,
    players: people,
    previous: history.at(-1)?.id ?? null,
  } as const;
  const previous = {
    ...state,
    ...GameSessionsAttr({
      current: history.at(-1) ?? null,
      history: history.slice(0, -1),
    }),
  };
  const host = { identity: 'alice', ts: 1 };
  const allowed = tournamentForPairing(previous, host, games, pair);
  expect(allowed?.id).toBe(stamped.tournamentId);
  const restricted = {
    ...previous,
    ...SpaceMembersRoomAttr.restrictions([
      [current.white.person, current.black.person],
    ]),
  };
  expect(tournamentForPairing(restricted, host, games, pair)).toBeNull();
  return present(
    playGameSessionChoice(
      stamped,
      { gameId: current.id, revision: current.revision, operation: 'start' },
      { actor: current.creator, now: history.length * 10000 + 1 },
      games
    ),
    'started game'
  );
}

function victory(
  variant: HarnessGame,
  cup: Tournament,
  people: string[],
  history: GameSession[]
) {
  const now = history.length * 10000 + 2;
  if (isTurnHarnessGame(variant)) {
    const game = startGame(
      cup,
      people,
      history,
      games.byId(cup.game).initial()
    );
    const moves = recordedLine(variant, variant.fixtures.firstSideVictory);
    return moves.reduce(
      (g, move, i) =>
        present(playGameSessionMove(g, move, now + i, games), move),
      game
    );
  }
  const simulation = present(games.simulation(cup.game), 'simulation');
  for (const { initialPosition, expectedPosition } of variant.simulationFixtures
    .examples) {
    const final = present(
      simulation.codec.decode(expectedPosition),
      'final state'
    );
    const result = simulation.result(final);
    if (!result) continue;
    const game = startGame(cup, people, history, initialPosition);
    return finishGameSession(
      { ...game, fen: expectedPosition },
      gameSessionOutcome(result.winner, result.reason, game.sides),
      now
    );
  }
  throw new Error(cup.game + ' has no decisive simulation fixture');
}

function results(
  cup: Tournament,
  history: GameSession[],
  current: GameSession | null = null
) {
  return tournamentResults(cup, { history, current }, identify);
}

function checkScores(
  result: ReturnType<typeof results>,
  points: Map<string, number>,
  byes: Set<string>
) {
  expect(new Map(result.players.map((p) => [p.person, p.points]))).toEqual(
    points
  );
  for (const player of result.players)
    expect(player.byes).toBe(Number(byes.has(player.person)));
}
function playRounds(variant: HarnessGame, cup: Tournament) {
  const history: GameSession[] = [];
  const points = new Map(cup.players.map((p) => [p, 0]));
  const byes = new Set<string>();
  const tables = new Set<string>();
  const count = Math.floor(cup.players.length / cup.seats);
  function award(person: string) {
    points.set(person, present(points.get(person), person) + 3);
  }
  for (let round = 1; round <= 3; round++) {
    const before = results(cup, history);
    expect(before.round).toBe(round);
    expect(before.finished).toBe(false);
    expect(before.fixtures).toHaveLength(round * count);
    const open = before.fixtures.filter((f) => f.game === null);
    expect(open).toHaveLength(count);
    expect(before.byes).toHaveLength(cup.players.length % cup.seats);
    expect([...open.flatMap((f) => f.people), ...before.byes].sort()).toEqual(
      [...cup.players].sort()
    );
    for (const person of before.byes) {
      expect(byes.has(person)).toBe(false);
      byes.add(person);
      award(person);
    }
    checkScores(before, points, byes);
    for (const [index, { people }] of open.entries()) {
      expect(people).toHaveLength(cup.seats);
      const key = [...people].sort().join(',');
      expect(tables.has(key)).toBe(false);
      tables.add(key);
      const current = victory(variant, cup, people, history);
      expect(current.tournamentId).toBe(cup.id);
      expect(current.status).toBe('completed');
      award(current.white.person);
      const after = results(cup, history, current);
      history.push(current);
      const scored = after.fixtures.flatMap((f) => (f.game ? [f.game.id] : []));
      expect(scored.sort()).toEqual(history.map((g) => g.id).sort());
      expect(after.finished).toBe(round === 3 && index === count - 1);
      if (index < count - 1) {
        expect(after.round).toBe(round);
        expect(after.byes).toEqual(before.byes);
        expect(after.fixtures.filter((f) => !f.game)).toEqual(
          open.slice(index + 1)
        );
        checkScores(after, points, byes);
      }
    }
  }
  const final = results(cup, history);
  expect(final.finished).toBe(true);
  expect(final.round).toBe(3);
  expect(final.fixtures).toHaveLength(3 * count);
  checkScores(final, points, byes);
}

for (const variant of HARNESS_GAMES) {
  const game = variant.shared.id;
  const size = gameSides(games.byId(game)).length;
  test(
    game + ' plays three Swiss rounds and awards three points per bye',
    () => {
      playRounds(variant, register(game, size === 2 ? 5 : 8));
    }
  );

  test(
    game +
      ' rejects early Swiss pairings and rematches even with a tournament tag',
    () => {
      const cup = register(game, size * 2);
      const initial = results(cup, []);
      const first = present(initial.fixtures[0], 'first table');
      const second = present(initial.fixtures[1], 'second table');
      const played = victory(variant, cup, first.people, []);
      const pending = results(cup, [played]);
      const rematch = victory(variant, cup, first.people, [played]);
      expect(rematch.tournamentId).toBeUndefined();
      expect(
        results(cup, [played], { ...rematch, tournamentId: cup.id })
      ).toEqual(pending);
      const last = victory(variant, cup, second.people, [played]);
      const next = results(cup, [played], last);
      expect(next.round).toBe(2);
      const future = present(
        next.fixtures.find((f) => !f.game),
        'next pairing'
      );
      const early = victory(variant, cup, future.people, [played]);
      expect(early.tournamentId).toBeUndefined();
      const tagged = { ...early, id: 'early', tournamentId: cup.id };
      expect(results(cup, [played], tagged)).toEqual(pending);
      expect(results(cup, [played, tagged], last)).toEqual(next);
    }
  );
}

test('eight-player Swiss chess pairs winners together and protects the assigned seats', () => {
  const cup = register('chess', 8);
  const position = games.byId(cup.game).initial();
  const history: GameSession[] = [];
  const winners = new Set<string>();
  const first = results(cup, history);
  expect(first.fixtures).toHaveLength(4);
  for (const [index, { people }] of first.fixtures.entries()) {
    const swapped = startGame(cup, [...people].reverse(), history, position);
    expect(swapped.tournamentId).toBeUndefined();
    const game = startGame(cup, people, history, position);
    const loser = index % 2 === 0 ? game.white.person : game.black.person;
    winners.add(index % 2 === 0 ? game.black.person : game.white.person);
    const current = present(
      playGameSessionChoice(
        game,
        { gameId: game.id, revision: game.revision, operation: 'resign' },
        { actor: loser, now: present(game.startedAt, 'start') + 1 },
        games
      ),
      'resignation'
    );
    history.push(current);
  }
  const second = results(cup, history);
  expect(second.round).toBe(2);
  const open = second.fixtures.filter((f) => !f.game);
  expect(open).toHaveLength(4);
  for (const { people } of open)
    expect(new Set(people.map((p) => winners.has(p))).size).toBe(1);
});

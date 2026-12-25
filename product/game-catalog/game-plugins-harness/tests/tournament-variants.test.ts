import { expect, test } from 'bun:test';
import {
  createTurnGames,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import {
  competitiveGame,
  tournamentResults,
  weeklyResults,
  weekStart,
} from '@product/game-session-client/weekly-standings';
import {
  type HarnessGame,
  isTurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { recordedLine } from '@product/game-session-harness/played-rules';
import { rematchGameSession } from '@product/game-session-shared/game-session-configuration';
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
  type Tournament,
  TournamentsAttr,
  tournamentStart,
} from '@product/game-session-shared/space-tournament';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import { present } from './present-value';

const games = createTurnGames(HARNESS_GAMES.map((g) => g.shared.registration));
const identify = (fen: string) => competitiveGame(games, fen);
const entrants = ['alice', 'bob', 'carol', 'dan', 'eve', 'frank'];

function tournament(game: string): Tournament {
  const seats = gameSides(games.byId(game)).length;
  return {
    id: 'cup-' + game,
    game,
    seats,
    players: entrants.slice(0, seats),
    createdAt: 0,
    first: 0,
    limit: null,
  };
}

function table(cup: Tournament, position = games.byId(cup.game).initial()) {
  const game = newGameSession({
    id: 'match-' + cup.game,
    creator: 'alice',
    position,
    sides: gameSides(games.byId(cup.game)),
  });
  for (const [index, side] of game.sides.entries()) {
    game[side] = { kind: 'person', person: present(entrants[index], side) };
    game.ready.push(side);
  }
  return game;
}

function stamp(
  cup: Tournament,
  current: GameSession,
  history: GameSession[] = []
) {
  return tournamentStart(
    { ...TournamentsAttr([cup]), ...GameSessionsAttr({ current, history }) },
    current,
    games
  );
}

function choose(game: GameSession, operation: 'start' | 'resign', now: number) {
  return present(
    playGameSessionChoice(
      game,
      { gameId: game.id, revision: game.revision, operation },
      { actor: 'alice', now },
      games
    ),
    operation
  );
}

function victory(variant: HarnessGame, cup: Tournament) {
  if (isTurnHarnessGame(variant)) {
    const moves = recordedLine(variant, variant.fixtures.firstSideVictory);
    const started = choose(stamp(cup, table(cup)), 'start', 1);
    return moves.reduce(
      (game, move, i) =>
        present(playGameSessionMove(game, move, i + 2, games), move),
      started
    );
  }
  const simulation = present(games.simulation(cup.game), 'simulation');
  for (const fixture of variant.simulationFixtures.examples) {
    const start = present(
      simulation.codec.decode(fixture.initialPosition),
      'start'
    );
    const engine = new FixedStepSimulation(start, simulation.step, {
      ...simulation.timing,
      seed: fixture.seed,
    });
    for (const input of fixture.inputs)
      expect(engine.enqueue(input).accepted).toBe(true);
    engine.advanceTicks(fixture.ticks);
    const result = simulation.result(engine.current());
    if (!result) continue;
    const fen = simulation.codec.encode(engine.current());
    expect(fen).toBe(fixture.expectedPosition);
    const game = choose(
      stamp(cup, table(cup, fixture.initialPosition)),
      'start',
      1
    );
    return finishGameSession(
      { ...game, fen },
      gameSessionOutcome(result.winner, result.reason, game.sides),
      2
    );
  }
  throw new Error(cup.game + ' has no decisive simulation fixture');
}

function checkScore(cup: Tournament, current: GameSession) {
  const history = [
    { ...current, id: 'untagged', tournamentId: undefined },
    { ...current, id: 'different', tournamentId: 'another-cup' },
  ];
  const result = tournamentResults(cup, { history, current }, identify);
  expect(result.finished).toBe(true);
  expect(result.fixtures).toHaveLength(1);
  expect(result.fixtures[0]?.game?.id).toBe(current.id);
  expect(result.players.map((row) => [row.person, row.points])).toEqual(
    cup.players.map((person, i) => [person, i === 0 ? 3 : 0])
  );
  const again = rematchGameSession(
    current,
    { id: 'rematch', creator: current.creator },
    cup.players,
    games
  );
  expect(again.white.person).not.toBe(current.white.person);
  expect(stamp(cup, again, [current]).tournamentId).toBeUndefined();
}

for (const variant of HARNESS_GAMES) {
  const id = variant.shared.id;
  test(
    id + ' scores its decisive human game only for the matching tournament',
    () => {
      const cup = tournament(id);
      expect(games.offers(id, 'vs-human')).toBe(true);
      const game = victory(variant, cup);
      expect(game.status).toBe('completed');
      expect(game.tournamentId).toBe(cup.id);
      expect(identify(game.fen)).toBe(id);
      checkScore(cup, game);
    }
  );

  test(
    id +
      ' groups six entrants into distinct full tables and excludes unregistered players',
    () => {
      const cup = tournament(id);
      const results = tournamentResults(
        { ...cup, players: entrants },
        { current: null, history: [] },
        identify
      );
      const count = cup.seats === 3 ? 20 : 15;
      expect(results.fixtures).toHaveLength(count);
      for (const { people } of results.fixtures)
        expect(new Set(people).size).toBe(cup.seats);
      const groups = results.fixtures.map(({ people }) =>
        [...people].sort().join(',')
      );
      expect(new Set(groups).size).toBe(count);
      for (const person of entrants)
        expect(
          results.fixtures.filter(({ people }) => people.includes(person))
        ).toHaveLength((count * cup.seats) / entrants.length);
      const outsider = {
        ...table(cup),
        black: { kind: 'person' as const, person: 'visitor' },
      };
      expect(stamp(cup, outsider).tournamentId).toBeUndefined();
      const wrongSize = { ...cup, seats: cup.seats === 2 ? 3 : 2 };
      expect(stamp(wrongSize, table(cup)).tournamentId).toBeUndefined();
      if (cup.seats > 2) {
        const start = choose(stamp(cup, table(cup)), 'start', 1);
        const current = choose(start, 'resign', 2);
        expect(current.outcomeReason).toBe('participant withdrew');
        expect(
          tournamentResults(cup, { current, history: [] }, identify).finished
        ).toBe(false);
        expect(stamp(cup, table(cup), [current]).tournamentId).toBe(cup.id);
      }
    }
  );
}

function resignInRally(cup: Tournament, scoring: string, endedAt: number) {
  const rules = games.byId('pong');
  const initial = present(
    rules.configuration?.apply(rules.initial(), scoring),
    scoring
  );
  const game = choose(stamp(cup, table(cup, initial)), 'start', 1);
  const simulation = present(games.simulation('pong'), 'Pong');
  const engine = new FixedStepSimulation(
    present(simulation.codec.decode(initial), 'court'),
    simulation.step,
    { ...simulation.timing, seed: 'tournament' }
  );
  for (let tick = 0; tick < simulation.timing.tickRate * 4; tick++)
    engine.advanceTicks(1);
  const state = engine.current();
  expect(simulation.phase?.(state)).toBe('running');
  expect(simulation.result(state)).toBeNull();
  const fen = simulation.codec.encode(state);
  const ended = choose({ ...game, id: scoring, fen }, 'resign', endedAt);
  expect(ended.outcome).toBe('black wins by resignation');
  return ended;
}

test('resigning during Endless Rally never claims a competitive Pong fixture or weekly score', () => {
  const cup = tournament('pong');
  const shared = resignInRally(cup, 'scoring=survival', 5000);
  const competitive = resignInRally(cup, 'scoring=rally', 10000);
  expect(shared.tournamentId).toBeUndefined();
  expect(identify(shared.fen)).toBeUndefined();
  expect(competitive.tournamentId).toBe(cup.id);
  expect(identify(competitive.fen)).toBe('pong');
  const sessions = { history: [shared], current: competitive };
  const results = tournamentResults(cup, sessions, identify);
  expect(results.fixtures[0]?.game?.id).toBe(competitive.id);
  expect(results.players[0]?.person).toBe('bob');
  const week = weeklyResults(sessions, identify).get(weekStart(10000));
  expect(week?.get('bob')?.results).toEqual([{ game: competitive, points: 3 }]);
});

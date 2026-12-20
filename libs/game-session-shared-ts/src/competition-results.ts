import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { arenaExcluded, arenaPaused, withinArena } from './arena-membership';
import { createArenaRotation } from './arena-rotation';
import {
  gameSessionOutcome,
  gameSessionOutcomeReason,
  gameSessionWinners,
} from './game-session-outcome';
import {
  type GameSession,
  type GameSessions,
  gameSessionTerminal,
} from './game-session-state';
import type { Tournament } from './space-tournament';
import { type SwissRound, swissPairings } from './swiss-pairings';

export function competitiveGame(rules: TurnGames, fen: string) {
  const game = rules.games.find((item) => item.rules.recognizes(fen))?.rules;
  return game?.cooperative?.(fen) ? undefined : game?.id;
}

export const WEEK = 7 * 86400000;
export function weekStart(time: number) {
  const monday = 4 * 86400000;
  return monday + Math.floor((time - monday) / WEEK) * WEEK;
}

type Score = {
  game: GameSession;
  points: number;
};

type Player = {
  person: string;
  points: number;
  results: Score[];
};

function entrants(game: GameSession) {
  if (!eligible(game) || game.sides.length < 2) return null;
  const people = game.sides.map((side) => game[side].person);
  if (
    game.sides.some((side) => game[side].kind !== 'person') ||
    people.some((person) => !person) ||
    new Set(people).size !== people.length
  )
    return null;
  const winners = gameSessionWinners(game);
  if (!winners.length || winners.some((side) => !game.sides.includes(side)))
    return null;
  if (!validOutcome(game, winners)) return null;
  return { people, winners };
}

export function weeklyResults(
  sessions: GameSessions,
  gameId: (fen: string) => string | undefined
) {
  const weeks = new Map<number, Map<string, Player>>();
  const seen = new Set<string>();
  const games = sessions.current
    ? [...sessions.history, sessions.current]
    : [...sessions.history];
  games.sort(
    (a, b) =>
      (a.endedAt ?? 0) - (b.endedAt ?? 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
  for (const game of games) {
    const group = entrants(game);
    if (!group || game.endedAt === null) continue;
    const id = gameId(game.fen);
    if (!id) continue;
    const monday = weekStart(game.endedAt);
    const key = JSON.stringify([monday, id, [...group.people].sort()]);
    if (seen.has(key)) continue;
    seen.add(key);
    const table = weeks.get(monday) ?? new Map<string, Player>();
    weeks.set(monday, table);
    award(table, game, group.winners);
  }
  return weeks;
}

export function standings(week: ReadonlyMap<string, Player> | undefined) {
  const players = [...(week?.values() ?? [])].sort(
    (a, b) =>
      b.points - a.points ||
      (a.person < b.person ? -1 : a.person > b.person ? 1 : 0)
  );
  let rank = 0;
  return players.map((player, i) => {
    if (player.points !== players[i - 1]?.points) rank = i + 1;
    return { ...player, rank };
  });
}

function award(
  table: Map<string, Player>,
  game: GameSession,
  winners: readonly GameSession['sides'][number][]
) {
  for (const side of game.sides) {
    const person = game[side].person;
    const player = table.get(person) ?? { person, points: 0, results: [] };
    const points =
      game.outcome === 'draw'
        ? 1
        : winners.includes(side)
          ? winners.length > 1
            ? 2
            : 3
          : 0;
    player.points += points;
    player.results.push({ game, points });
    table.set(person, player);
  }
}

function validOutcome(
  game: GameSession,
  winners: ReturnType<typeof gameSessionWinners>
) {
  if (game.outcome === 'draw') return true;
  const side = winners[0];
  if (winners.length === 1) {
    if (
      game.outcome === side + ' wins on time' ||
      game.outcome === side + ' wins because the opponent stayed away'
    )
      return true;
    if (
      game.sides.length === 2 &&
      game.outcome ===
        side +
          ' wins because ' +
          (side === 'white' ? 'black' : 'white') +
          ' stayed away'
    )
      return true;
  }
  const reason = gameSessionOutcomeReason(game.outcome);
  return (
    Boolean(reason.trim()) &&
    gameSessionOutcome(winners, reason, game.sides) === game.outcome
  );
}

function validTimes(game: GameSession) {
  return (
    game.startedAt !== null &&
    Number.isFinite(game.startedAt) &&
    game.endedAt !== null &&
    game.endedAt >= game.startedAt &&
    Number.isFinite(game.endedAt)
  );
}

function eligible(game: GameSession) {
  return (
    game.status === 'completed' &&
    game.outcomeReason !== 'participant withdrew' &&
    game.mode === 'vs-human' &&
    game.hadStandIn === false &&
    game.standIns.length === 0 &&
    validTimes(game)
  );
}

type Fixture = { people: string[]; game: GameSession | null };
function pairings(players: readonly string[], size: number): Fixture[] {
  const groups: string[][] = [[]];
  for (const person of players) {
    const next = groups
      .filter((g) => g.length < size)
      .map((g) => [...g, person]);
    groups.push(...next);
  }
  return groups
    .filter((group) => group.length === size)
    .map((group) => ({
      people: balancedSeats(players, group),
      game: null,
    }));
}

function balancedSeats(players: readonly string[], group: string[]) {
  const distance = (person: string, first: string) =>
    (players.indexOf(person) - players.indexOf(first) + players.length) %
    players.length;
  const rotation = group.map((first, i) => {
    const order = [...group.slice(i), ...group.slice(0, i)];
    return { order, key: order.map((p) => distance(p, first)).join(',') };
  });
  return rotation.reduce((best, choice) =>
    choice.key < best.key ? choice : best
  ).order;
}

function eligibleGames(tournament: Tournament, sessions: GameSessions) {
  if (tournament.first === null) return [];
  const games = sessions.current
    ? [...sessions.history, sessions.current]
    : sessions.history;
  return games.slice(tournament.first, tournament.limit ?? undefined);
}

function drawRound(
  tournament: Tournament,
  players: Map<string, Player>,
  rounds: SwissRound[],
  fixtures: Fixture[]
) {
  const points = new Map([...players].map(([id, row]) => [id, row.points]));
  const round = swissPairings(
    tournament.players,
    tournament.seats,
    rounds,
    points
  );
  rounds.push(round);
  for (const person of round.byes) {
    const player = players.get(person);
    if (player) player.points += 3;
  }
  for (const people of round.groups) fixtures.push({ people, game: null });
}

export function matchesClock(entry: Tournament, game: GameSession) {
  const clock = entry.clock;
  return (
    !clock ||
    (clock.minutes === game.minutes && clock.increment === game.increment)
  );
}

function matchesEvent(game: GameSession, tournament: Tournament) {
  return (
    (!tournament.options || game.tournamentRules === tournament.id) &&
    game.tournamentId === tournament.id &&
    matchesClock(tournament, game)
  );
}

function scoreGame(
  game: GameSession,
  tournament: Tournament,
  scores: { fixtures: Fixture[]; table: Map<string, Player> },
  identify: (fen: string) => string | undefined
) {
  if (!matchesEvent(game, tournament)) return false;
  const { fixtures, table } = scores;
  const group = entrants(game);
  if (
    !group ||
    group.people.length !== tournament.seats ||
    identify(game.fen) !== tournament.game
  )
    return false;
  const fixture =
    tournament.format === 'arena'
      ? arenaMatch(tournament, game, group.people, fixtures)
      : fixtures.find((match) =>
          match.people.every((p, i) =>
            tournament.format === 'swiss'
              ? group.people[i] === p
              : group.people.includes(p)
          )
        );
  if (!fixture || fixture.game) return false;
  fixture.game = game;
  award(table, game, group.winners);
  return true;
}

function arenaMatch(
  entry: Tournament,
  game: GameSession,
  people: string[],
  fixtures: Fixture[]
) {
  const pending = fixtures.at(-1);
  if (
    !pending ||
    game.tournamentPairing !== entry.id ||
    !withinArena(entry, game.startedAt)
  )
    return null;
  return pending.people.every((player, i) => people[i] === player)
    ? pending
    : null;
}

function arenaFixtures(
  entry: Tournament,
  sessions: GameSessions,
  table: Map<string, Player>,
  identify: (fen: string) => string | undefined
) {
  const fixtures: Fixture[] = [];
  if (entry.first === null) return fixtures;
  const rotation = createArenaRotation(entry.players, entry.seats);
  const ids = new Set<string>();
  const games = eligibleGames(entry, sessions);
  const first = entry.first;
  const draw = (offset: number) =>
    rotation.next(arenaExcluded(entry, first + offset));
  for (const [offset, game] of games.entries()) {
    if (game.tournamentPairing !== entry.id || ids.has(game.id)) continue;
    const people = draw(offset);
    if (!people.length) return fixtures;
    fixtures.push({ people, game: null });
    if (!scoreGame(game, entry, { fixtures, table }, identify)) {
      if (!gameSessionTerminal(game)) return fixtures;
      fixtures.pop();
      continue;
    }
    ids.add(game.id);
    rotation.played(people);
  }
  const pending = entry.limit === null ? draw(games.length) : [];
  if (pending.length) fixtures.push({ people: pending, game: null });
  return fixtures;
}

function eventTable(tournament: Tournament) {
  const table = new Map<string, Player>();
  for (const person of tournament.players)
    table.set(person, { person, points: 0, results: [] });
  return table;
}

export function tournamentResults(
  tournament: Tournament,
  sessions: GameSessions,
  identify: (fen: string) => string | undefined
) {
  const table = eventTable(tournament);
  if (tournament.format === 'arena') {
    const fixtures = arenaFixtures(tournament, sessions, table, identify);
    return standingsSummary(tournament, fixtures, table, []);
  }
  const swiss = tournament.format === 'swiss';
  const fixtures: Fixture[] = swiss
    ? []
    : pairings(tournament.players, tournament.seats);
  const rounds: SwissRound[] = [];
  if (swiss && tournament.first !== null)
    drawRound(tournament, table, rounds, fixtures);
  for (const game of eligibleGames(tournament, sessions)) {
    if (!scoreGame(game, tournament, { fixtures, table }, identify)) continue;
    if (swiss && rounds.length < 3 && fixtures.every((f) => f.game))
      drawRound(tournament, table, rounds, fixtures);
  }
  return standingsSummary(tournament, fixtures, table, rounds);
}

function standingsSummary(
  tournament: Tournament,
  fixtures: Fixture[],
  table: Map<string, Player>,
  rounds: SwissRound[]
) {
  const swiss = tournament.format === 'swiss';
  return {
    fixtures,
    players: standings(table).map((player) => ({
      ...player,
      ...(tournament.limit === null && arenaPaused(tournament, player.person)
        ? { paused: true }
        : {}),
      withdrawn: !!tournament.withdrawals?.some(
        (w) => w.person === player.person
      ),
      byes: rounds.filter((r) => r.byes.includes(player.person)).length,
    })),
    round: rounds.length,
    byes: rounds.at(-1)?.byes ?? [],
    total: swiss
      ? 3 * Math.floor(tournament.players.length / tournament.seats)
      : fixtures.length,
    finished:
      tournament.format === 'arena'
        ? tournament.limit !== null
        : fixtures.length > 0 && fixtures.every((match) => match.game !== null),
  };
}

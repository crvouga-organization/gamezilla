import { assert } from '@platform/assert-shared/singleton';
import type { RoomState } from '@platform/room-shared/types';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { GameCommandContext } from '@product/spaces-shared/game';
import {
  arenaExcluded,
  arenaPaused,
  recordWithdrawal,
  shortRoster,
  withinArena,
} from './arena-membership';
import { createArenaRotation } from './arena-rotation';
import {
  gameSessionOutcome,
  gameSessionOutcomeReason,
  gameSessionWinners,
} from './game-session-outcome';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
  gameSessionTerminal,
} from './game-session-state';
import type { Tournament } from './space-tournament';
import {
  remainingSwissPairings,
  roundRobin,
  type SwissRound,
  swissPairings,
} from './swiss-pairings';

export function competitiveGame(rules: TurnGames, fen: string) {
  const game = findPositionRules(rules, fen);
  return game?.cooperative?.(fen) ? undefined : game?.id;
}

export const WEEK = 7 * 86400000;
export function weekStart(time: number) {
  const monday = 4 * 86400000;
  return monday + Math.floor((time - monday) / WEEK) * WEEK;
}

export const RESULT_POINTS = {
  win: 3,
  sharedWin: 2,
  draw: 1,
  loss: 0,
} as const;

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
  const winnerPoints =
    game.outcome === 'draw'
      ? RESULT_POINTS.draw
      : winners.length > 1
        ? RESULT_POINTS.sharedWin
        : RESULT_POINTS.win;
  for (const side of game.sides) {
    const person = game[side].person;
    const player = table.get(person) ?? { person, points: 0, results: [] };
    const points = winners.includes(side) ? winnerPoints : RESULT_POINTS.loss;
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

type Fixture = { people: string[]; game: GameSession | null; round?: number };

function eligibleGames(tournament: Tournament, sessions: GameSessions) {
  if (tournament.first === null) return [];
  const games = sessions.current
    ? [...sessions.history, sessions.current]
    : sessions.history;
  return games.slice(tournament.first, tournament.limit ?? undefined);
}

function drawNextRound(
  tournament: Tournament,
  players: Map<string, Player>,
  active: string[],
  { rounds, fixtures }: { rounds: SwissRound[]; fixtures: Fixture[] }
) {
  if (
    tournament.first === null ||
    rounds.length >= 3 ||
    fixtures.some((f) => !f.game)
  )
    return;
  const points = new Map([...players].map(([id, row]) => [id, row.points]));
  const draw =
    active.length === tournament.players.length
      ? swissPairings
      : remainingSwissPairings;
  const round = draw(active, tournament.seats, rounds, points);
  if (!round) return;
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

function tournamentEntrants(
  game: GameSession,
  tournament: Tournament,
  identify: (fen: string) => string | undefined
) {
  if (
    game.tournamentId !== tournament.id ||
    (tournament.options && game.tournamentRules !== tournament.id) ||
    !matchesClock(tournament, game) ||
    game.sides.length !== tournament.seats
  )
    return null;
  if (tournament.format === 'arena' && !withinArena(tournament, game.startedAt))
    return null;
  const group = entrants(game);
  return group && identify(game.fen) === tournament.game ? group : null;
}

function assignedSeats(expected: string[], played: string[]) {
  return expected.every((person, i) => person === played[i]);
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
  function pending(offset: number) {
    const people = draw(offset);
    if (people.length) fixtures.push({ people, game: null });
    return fixtures;
  }
  for (const [offset, game] of games.entries()) {
    if (game.tournamentPairing !== entry.id || ids.has(game.id)) continue;
    if (!gameSessionTerminal(game)) return pending(offset);
    const people = draw(offset);
    if (!people.length) return fixtures;
    const group = tournamentEntrants(game, entry, identify);
    if (!group || !assignedSeats(people, group.people)) continue;
    fixtures.push({ people, game });
    award(table, game, group.winners);
    ids.add(game.id);
    rotation.played(people);
  }
  return entry.limit === null ? pending(games.length) : fixtures;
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
  const schedule = tournamentSchedule(tournament, table);
  const games = eligibleGames(tournament, sessions);
  const first = tournament.first ?? 0;
  for (const [offset, game] of games.entries()) {
    const group = tournamentEntrants(game, tournament, identify);
    schedule.withdrawBefore(first + offset, group?.people);
    if (!group) continue;
    const fixture = schedule
      .fixtures()
      .find(({ people }) =>
        tournament.format === 'swiss'
          ? assignedSeats(people, group.people)
          : people.every((person) => group.people.includes(person))
      );
    if (!fixture || fixture.game) continue;
    fixture.game = game;
    award(table, game, group.winners);
    schedule.advance();
  }
  schedule.withdrawBefore(tournament.limit ?? Infinity);
  return standingsSummary(
    tournament,
    schedule.fixtures(),
    table,
    schedule.rounds
  );
}

function tournamentSchedule(
  tournament: Tournament,
  table: Map<string, Player>
) {
  const swiss = tournament.format === 'swiss';
  const schedule = swiss
    ? []
    : roundRobin(tournament.players, tournament.seats);
  let fixtures: Fixture[] = schedule.flatMap((groups, i) =>
    groups.map((people) => ({ people, game: null, round: i + 1 }))
  );
  const rounds: SwissRound[] = [];
  let active = tournament.players;
  const advance = () => {
    if (swiss) drawNextRound(tournament, table, active, { rounds, fixtures });
  };
  advance();
  const withdrawals = tournament.withdrawals ?? [];
  let index = 0;
  function withdrawBefore(next: number, settling?: string[]) {
    if (index === withdrawals.length) return;
    for (const { person, first } of withdrawals.slice(index)) {
      if (first > next) break;
      index++;
      active = active.filter((p) => p !== person);
      fixtures = fixtures.filter(
        (f) =>
          f.game ||
          !f.people.includes(person) ||
          (swiss && settling && assignedSeats(f.people, settling))
      );
      advance();
    }
  }
  return {
    fixtures: () => fixtures,
    rounds,
    advance,
    withdrawBefore,
  };
}

function standingsSummary(
  tournament: Tournament,
  fixtures: Fixture[],
  table: Map<string, Player>,
  rounds: SwissRound[]
) {
  assert.positiveInteger(
    tournament.seats,
    'tournament standings summary requires a positive seat count'
  );
  const swiss = tournament.format === 'swiss';
  const pending = fixtures.find((f) => !f.game);
  const { round, scheduled, byes } = roundDetails(
    tournament,
    fixtures,
    rounds,
    pending
  );
  const remaining =
    tournament.players.length - (tournament.withdrawals?.length ?? 0);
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
    round,
    roundCount: swiss ? 3 : scheduled,
    swiss,
    byes,
    total: swiss
      ? fixtures.length +
        (pending
          ? (3 - rounds.length) * Math.floor(remaining / tournament.seats)
          : 0)
      : fixtures.length,
    finished:
      tournament.format === 'arena'
        ? tournament.limit !== null
        : tournament.first !== null && !pending,
  };
}

function roundDetails(
  tournament: Tournament,
  fixtures: Fixture[],
  rounds: SwissRound[],
  pending: Fixture | undefined
) {
  const scheduled = fixtures.at(-1)?.round ?? 0;
  const round = scheduled ? (pending?.round ?? scheduled) : rounds.length;
  const playing = fixtures
    .filter((f) => f.round === round)
    .flatMap((f) => f.people);
  const byes =
    scheduled && pending
      ? tournament.players.filter(
          (person) =>
            !playing.includes(person) &&
            !tournament.withdrawals?.some((w) => w.person === person)
        )
      : (rounds.at(-1)?.byes ?? []);
  return { round, scheduled, byes };
}

export function withdrawEntrant(
  state: RoomState,
  entry: Tournament,
  ctx: Pick<GameCommandContext, 'identity' | 'ts'>,
  rules: TurnGames
) {
  const update = recordWithdrawal(state, entry, ctx.identity, ctx.ts);
  if (!update || entry.format === 'arena') return update;
  if (
    shortRoster(entry) ||
    tournamentResults(entry, GameSessionsAttr.from(state), (fen) =>
      competitiveGame(rules, fen)
    ).finished
  )
    return null;
  return update;
}

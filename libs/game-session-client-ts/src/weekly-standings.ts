import {
  gameSessionOutcome,
  gameSessionOutcomeReason,
  gameSessionWinners,
} from '@libs/game-session-shared-ts/game-session-outcome';
import type {
  GameSession,
  GameSessions,
} from '@libs/game-session-shared-ts/game-session-state';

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

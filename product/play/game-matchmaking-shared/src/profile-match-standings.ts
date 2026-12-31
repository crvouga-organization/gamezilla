import { rankEntries } from '@platform/sync-engine-results-shared/result-ranking';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { offeredMatchChoices } from './match-choice';
import { computerPlays } from './match-turn-limit';
import { matchDrawn, matchWinners } from './match-winners';
import type { MultiplayerRoster } from './multiplayer-roster';
import { multiplayerOwner, multiplayerSides } from './multiplayer-roster';
import type {
  HeadToHeadScore,
  MatchActivityEntry,
  MatchBoard,
  MatchGameBoard,
} from './profile-match-queries';
import { PROFILE_BOARD_LIMITS } from './profile-match-queries';
import { type ClockSpeed, gameSpeed, MULTIPLAYER_SPEEDS } from './time-control';

export const PUZZLE_POOL_PREFIX = 'puzzles:';

export type RatingPoolChoice = {
  readonly gameId: string;
  readonly pool: string;
  readonly kind: ClockSpeed | 'game' | 'puzzles';
};

export function ratingPoolChoices(rules: TurnGames): RatingPoolChoice[] {
  const choices: RatingPoolChoice[] = [];
  for (const game of rules.games) {
    const gameId = game.rules.id;
    const { matchmaking, puzzles } = game.capabilities;
    if (matchmaking) {
      const speeds = matchmaking.clockChoices
        ? MULTIPLAYER_SPEEDS
        : (['game'] as const);
      for (const kind of speeds)
        choices.push({
          gameId,
          kind,
          pool: gameSpeed(matchmaking.namespace, kind),
        });
    }
    if (puzzles)
      choices.push({
        gameId,
        kind: 'puzzles',
        pool: PUZZLE_POOL_PREFIX + puzzles.namespace,
      });
  }
  return choices;
}

export type FinishedMatch = MultiplayerRoster & {
  readonly outcome: string;
  readonly stand_ins?: string | null;
  readonly winners?: string | null;
  readonly time_control: string | null;
  readonly fen: string;
};

function nullableText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function finishedMatchOf(
  row: Readonly<Record<string, unknown>>
): FinishedMatch {
  return {
    white_id: String(row['white_id'] ?? ''),
    black_id: String(row['black_id'] ?? ''),
    red_id: nullableText(row['red_id']),
    blue_id: nullableText(row['blue_id']),
    outcome: String(row['outcome'] ?? ''),
    stand_ins: nullableText(row['stand_ins']),
    winners: nullableText(row['winners']),
    time_control: nullableText(row['time_control']),
    fen: String(row['fen'] ?? ''),
  };
}

export function matchGameIdOf(
  rules: TurnGames
): (match: Pick<FinishedMatch, 'time_control' | 'fen'>) => string | null {
  const byChoice = new Map(
    offeredMatchChoices(rules).map(({ id }) => [id, rules.forControl(id).id])
  );
  return (match) =>
    byChoice.get(match.time_control ?? '') ??
    findPositionRules(rules, match.fen)?.id ??
    null;
}

export function matchSpeedOf(rules: TurnGames) {
  const speeds = new Map<string, ClockSpeed>();
  for (const choice of offeredMatchChoices(rules)) {
    const suffix = choice.ratingPool.split(':').at(-1);
    const speed = MULTIPLAYER_SPEEDS.find((value) => value === suffix);
    if (speed) speeds.set(choice.id, speed);
  }
  return (match: FinishedMatch) => speeds.get(match.time_control ?? '');
}

export function matchResultFor(
  match: Pick<
    FinishedMatch,
    'outcome' | 'winners' | 'stand_ins' | keyof MultiplayerRoster
  >,
  viewer: string
): MatchActivityEntry['result'] {
  if (computerPlays(match, viewer)) return 'lost';
  if (matchDrawn(match)) return 'draw';
  return matchWinners(match).some(
    (side) => multiplayerOwner(match, side) === viewer
  )
    ? 'won'
    : 'lost';
}

const POINTS = { won: 2, draw: 1, lost: 0 } as const;

export function withGameBetween(
  score: HeadToHeadScore,
  match: FinishedMatch,
  one: string,
  other: string
): HeadToHeadScore {
  const mine = POINTS[matchResultFor(match, one)];
  const theirs = POINTS[matchResultFor(match, other)];
  return {
    played: score.played + 1,
    won: score.won + (mine > theirs ? 1 : 0),
    lost: score.lost + (mine < theirs ? 1 : 0),
    drawn: score.drawn + (mine === theirs && mine > POINTS.lost ? 1 : 0),
  };
}

export function headToHeadTotal(
  games: readonly HeadToHeadScore[]
): HeadToHeadScore {
  const total = { played: 0, won: 0, lost: 0, drawn: 0 };
  for (const game of games) {
    total.played += game.played;
    total.won += game.won;
    total.lost += game.lost;
    total.drawn += game.drawn;
  }
  return total;
}

export function boardOf(
  matches: readonly Pick<
    FinishedMatch,
    'outcome' | 'winners' | keyof MultiplayerRoster
  >[],
  owner?: string,
  hidden?: ReadonlySet<string>
): MatchBoard {
  const scores = new Map<string, { wins: number; games: number }>();
  for (const match of matches) {
    const winners = matchWinners(match);
    for (const side of multiplayerSides(match)) {
      const person = multiplayerOwner(match, side);
      if (person.startsWith('deleted:') || hidden?.has(person)) continue;
      const score = scores.get(person) ?? { wins: 0, games: 0 };
      score.games += 1;
      if (winners.includes(side)) score.wins += 1;
      scores.set(person, score);
    }
  }
  const ranked = rankEntries(
    [...scores].map(([person, score]) => ({
      id: person,
      score: score.wins,
      games: score.games,
    }))
  );
  const standing = (entry: (typeof ranked)[number]) => ({
    person: entry.id,
    wins: entry.score,
    games: entry.games,
    rank: entry.rank,
  });
  const outside = owner
    ? ranked.find(
        (row, index) =>
          index >= PROFILE_BOARD_LIMITS.players && row.id === owner
      )
    : undefined;
  return {
    entries: ranked.slice(0, PROFILE_BOARD_LIMITS.players).map(standing),
    ...(outside ? { outsideLeaders: standing(outside) } : {}),
    total: ranked.length,
  };
}

export function gameBoardsOf(
  matches: readonly FinishedMatch[],
  gameOf: (match: FinishedMatch) => string | null,
  owner?: string,
  options?: {
    speedOf: (match: FinishedMatch) => ClockSpeed | undefined;
    hidden?: ReadonlySet<string>;
  }
): MatchGameBoard[] {
  const { speedOf, hidden } = options ?? {};
  const groups = new Map<string, FinishedMatch[]>();
  for (const match of matches) {
    const id = gameOf(match);
    if (id === null) continue;
    const group = groups.get(id) ?? [];
    group.push(match);
    groups.set(id, group);
  }
  return [...groups]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, PROFILE_BOARD_LIMITS.games)
    .flatMap(([id, group]) => {
      const played = new Set(speedOf ? group.map(speedOf) : []);
      const speeds = MULTIPLAYER_SPEEDS.filter((speed) => played.has(speed));
      if (groups.size < 2 && speeds.length < 2) return [];
      return [
        {
          id,
          ...boardOf(group, owner, hidden),
          ...(speeds.length > 1 ? { speeds } : {}),
        },
      ];
    });
}

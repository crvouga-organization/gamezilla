import { present } from '@platform/assert-shared/present';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';

export type Choice = {
  key?: string;
  label: string;
  count: number;
  won: number;
  lost: number;
  draw: number;
};

export type PlayedLine = {
  readonly notation: readonly string[];
  readonly outcome: 'won' | 'lost' | 'draw';
};

export type ContinuationQuery = {
  readonly key: string | null;
  readonly start: number | null;
  readonly suffix: readonly string[];
};

type SearchLine = PlayedLine &
  (
    | { readonly gameId: string; readonly positions: readonly string[] }
    | { readonly visits: readonly number[] }
  );

export type ContinuationRequest = ContinuationQuery & {
  readonly kind: 'continuations';
  readonly games: readonly SearchLine[];
};

export type ContinuationPage = {
  readonly matches: readonly {
    readonly visits: readonly number[];
    readonly first: number | null;
  }[];
  readonly choices: readonly Choice[];
};

export function countResult(
  groups: Map<string, Choice>,
  label: string,
  outcome: PlayedLine['outcome']
) {
  const stats = groups.get(label) ?? {
    label,
    count: 0,
    won: 0,
    lost: 0,
    draw: 0,
  };
  stats.count++;
  stats[outcome]++;
  groups.set(label, stats);
}

export function matchReplies(
  groups: Map<string, Choice>,
  game: PlayedLine,
  visits: readonly number[],
  suffix: readonly string[]
) {
  let first: number | null = null;
  const seen = visits.length > 1 ? new Set<string>() : undefined;
  for (const ply of visits) {
    if (!suffix.every((move, i) => game.notation[ply + i] === move)) continue;
    const end = ply + suffix.length;
    first ??= end;
    const reply = game.notation[end];
    if (reply === undefined || seen?.has(reply)) continue;
    seen?.add(reply);
    countResult(groups, reply, game.outcome);
  }
  return first;
}

export function readPositionKey(
  key: (position: string) => string | undefined,
  position: string | undefined
) {
  if (!position) return undefined;
  try {
    return key(position);
  } catch {
    return undefined;
  }
}

function findVisits(
  rules: TurnGames,
  game: SearchLine,
  query: ContinuationQuery
) {
  if ('visits' in game) return game.visits;
  const key = present(
    rules.capability(game.gameId, 'history')?.positionKey,
    'registered history position key'
  );
  const visits: number[] = [];
  for (const [index, position] of game.positions.entries()) {
    if (readPositionKey(key, position) === query.key)
      visits.push(query.start ?? index);
  }
  return visits;
}

export function searchContinuations(
  rules: TurnGames,
  query: ContinuationRequest,
  signal: AbortSignal
): ContinuationPage {
  const groups = new Map<string, Choice>();
  const matches = query.games.map((game) => {
    signal.throwIfAborted();
    const visits = findVisits(rules, game, query);
    const first = matchReplies(groups, game, visits, query.suffix);
    return { visits, first };
  });
  return { matches, choices: [...groups.values()] };
}

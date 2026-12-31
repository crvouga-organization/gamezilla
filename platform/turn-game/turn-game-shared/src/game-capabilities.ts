import type {
  GameCapability,
  GamePositionRules,
  GameRules,
  RegisteredGame,
  TurnGames,
} from './game-rules';

export const BOT_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

export const GAME_CAPABILITIES = [
  'vs-human',
  'vs-bot',
  'matchmaking',
  'history',
  'puzzles',
] as const satisfies readonly GameCapability[];

export function isTurnRules(rules: GamePositionRules): rules is GameRules {
  return ['play', 'replay', 'legal', 'canWin', 'moves'].every(
    (key) => key in rules && typeof Reflect.get(rules, key) === 'function'
  );
}
export function offeredCapabilities(
  game: RegisteredGame
): readonly GameCapability[] {
  return GAME_CAPABILITIES.filter(
    (capability) => game.capabilities[capability] !== undefined
  );
}

export function positionReaders(
  games: readonly RegisteredGame[]
): readonly GamePositionRules[] {
  return games.flatMap((game) => [game.rules, ...(game.retainedRules ?? [])]);
}

export function positionEdition(position: string): string | undefined {
  if (!position.startsWith('@rules/')) return undefined;
  const end = position.indexOf(':');
  if (end < 0) throw new Error('Invalid persisted rules edition');
  return position.slice(0, end);
}

export function recognizesEdition(
  rules: GamePositionRules,
  position: string
): boolean {
  const edition =
    rules.edition === undefined
      ? undefined
      : '@rules/' + rules.id + '/' + rules.edition;
  return positionEdition(position) === edition && rules.recognizes(position);
}

export function findPositionRules(
  games: TurnGames,
  position: string
): GamePositionRules | undefined {
  try {
    return games.forPosition(position);
  } catch {
    return undefined;
  }
}

export function assertPositionReaders(readers: readonly GamePositionRules[]) {
  const identities = new Set<string>();
  for (const rules of readers) {
    const initial = rules.initial();
    const claimed = readers.filter((other) =>
      recognizesEdition(other, initial)
    );
    if (claimed.length !== 1 || claimed[0] !== rules)
      throw new Error(
        rules.id + ': its starting position must be recognized by it alone'
      );
    const identity = JSON.stringify([rules.id, rules.edition]);
    if (
      identities.has(identity) ||
      (rules.edition !== undefined && !/^[a-z0-9-]{1,40}$/.test(rules.edition))
    )
      throw new Error(rules.id + ': duplicate or invalid rules edition');
    identities.add(identity);
  }
}

const unprepared = new WeakSet<GamePositionRules>();
let paused: ReadonlySet<string> = new Set();

export function setPausedGames(games: readonly string[]) {
  paused = new Set(games);
}

export function acceptsGameStarts(rules: GamePositionRules) {
  return (
    !unprepared.has(rules) &&
    !paused.has(rules.id) &&
    !paused.has(rules.id + '@' + (rules.edition ?? '0_legacy'))
  );
}

export async function prepareAvailableGames(games: TurnGames) {
  const failures = await Promise.all(
    positionReaders(games.games).map(async (rules) => {
      if (!isTurnRules(rules) || !rules.prepare) return [];
      try {
        await rules.prepare();
        unprepared.delete(rules);
        return [];
      } catch {
        unprepared.add(rules);
        return [rules.id];
      }
    })
  );
  return failures.flat();
}

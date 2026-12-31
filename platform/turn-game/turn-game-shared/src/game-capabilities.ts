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

export function findPositionRules(
  games: TurnGames,
  position: string
): GamePositionRules | undefined {
  const matches = positionReaders(games.games).filter((rules) =>
    rules.recognizes(position)
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function assertPositionReaders(readers: readonly GamePositionRules[]) {
  for (const rules of readers) {
    const initial = rules.initial();
    const claimed = readers.filter((other) => other.recognizes(initial));
    if (claimed.length !== 1 || claimed[0] !== rules)
      throw new Error(
        rules.id + ': its starting position must be recognized by it alone'
      );
  }
}

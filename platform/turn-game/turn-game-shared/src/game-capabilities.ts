import type {
  GameCapability,
  GamePositionRules,
  GameRules,
  RegisteredGame,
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

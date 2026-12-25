import type { TurnHarnessGame } from '@libs/game-session-harness-ts/harness-game';

const WORDS = [
  'classic',
  'pop-out',
  '7x6',
  '8x7',
  '9x7-5',
  'series-1',
  'series-2',
  'series-3',
  'size:5',
  'size:7',
  'size:9',
  'walls:0',
  'walls:3',
  'walls:8',
  'walls:12',
  'alternate',
  'streak',
  'salvo',
  'powers-off',
  'powers-on',
  'powers-drops',
  'touching',
  'no-touch',
  'size=8',
  'size=10',
  'size=12',
  'quick',
  'single',
  'spot',
  'jd:on',
  'moon:sub',
  'moon:choice',
  'sun:on',
  'pass:none',
  'lead:rotate',
  'rules:qbreaks',
  'rules:t1points',
  'rules:open',
  'r1',
  'mini',
  'modern',
  'super',
  'short',
  'full',
  'strict',
  'double',
  'five',
] as const;

export function configurationWords(
  game: Pick<TurnHarnessGame, 'shared' | 'configurationChoices'>
): readonly string[] {
  const { configuration, initial } = game.shared.turnGame.rules;
  if (configuration === undefined) return [];
  const start = initial();
  return [...new Set([...(game.configurationChoices ?? []), ...WORDS])].filter(
    (word) => configuration.apply(start, word) !== null
  );
}

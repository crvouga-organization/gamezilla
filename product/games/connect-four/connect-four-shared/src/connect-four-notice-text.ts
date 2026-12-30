import type { GameNoticeText } from '@platform/turn-game-shared/game-rules';
import type { ConnectFour } from './connect-four';

export function connectFourEndingReason(game: ConnectFour): string | null {
  if (game.result === 0) return null;
  if (game.result === 3 && game.config.targetWins > 1) return 'round limit';
  if (game.result === 3)
    return game.config.mode === 'pop-out' ? 'move limit' : 'full board';
  if (game.config.targetWins > 1) return 'match series';
  return game.connect === 5 ? 'five in a row' : 'four in a row';
}

const ENDINGS: Readonly<Record<string, string>> = {
  'four in a row': 'Four in a row.',
  'five in a row': 'Five in a row.',
  'match series': 'Match series won.',
  'full board': 'The board is full. Game drawn.',
  'round limit': 'Round limit reached. Series drawn.',
  'move limit': 'Move limit reached. Game drawn.',
};

export const connectFourNoticeText = {
  timeoutDraw: (side) =>
    `${side === 'white' ? 'Red' : 'Yellow'} ran out of time, but the other side cannot win.`,
  side: (side) => (side === 'white' ? 'Red' : 'Yellow'),
  ending: (reason) => ENDINGS[reason],
} satisfies GameNoticeText;

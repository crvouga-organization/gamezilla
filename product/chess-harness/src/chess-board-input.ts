import { isSquare } from '@platform/chess-board-core-shared/geometry';
import type { ChessBoardPromotionChoice } from '@platform/chess-board-core-shared/probe';
import type { Square } from '@platform/chess-board-core-shared/types';

const PROMOTION_CHOICES: readonly ChessBoardPromotionChoice[] = [
  'q',
  'r',
  'b',
  'n',
  'cancel',
];

export function squareOf(text: string): Square {
  if (!isSquare(text)) throw new Error(`not a square: ${text}`);
  return text;
}

export function promotionChoiceOf(text: string): ChessBoardPromotionChoice {
  const choice = PROMOTION_CHOICES.find((option) => option === text);
  if (choice === undefined) throw new Error(`not a promotion choice: ${text}`);
  return choice;
}

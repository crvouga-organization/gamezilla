import {
  bonusSquareAt,
  cellName,
  neighbours,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import {
  boardTileCount,
  decodePosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { RULESET, seatOf } from '@libs/word-tiles-shared-ts/word-tiles-ruleset';
import { t } from '@lingui/core/macro';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';

function crossingSquares(board: string): number[] {
  if (board.length === 0) return [];
  const size = Math.sqrt(board.length);
  assert.positive(size, 'word tiles board dimension must be positive');
  const cells: number[] = [];
  const occupied = (at: number) => (board[at] ?? '.') !== '.';
  for (let cell = 0; cell < board.length; cell++) {
    if (occupied(cell)) continue;
    if (!occupied(cell - size) && !occupied(cell + size)) continue;
    const column = cell % size;
    if (
      (column > 0 && occupied(cell - 1)) ||
      (column < size - 1 && occupied(cell + 1))
    )
      cells.push(cell);
  }
  return cells;
}

function placementTip(
  board: string,
  scoreless: number,
  ruleset: string
): GameCompanionTip {
  const progress = boardTileCount(board) + scoreless;
  const crossings = crossingSquares(board);
  const size = Math.sqrt(board.length);
  const bonuses = Array.from(
    { length: board.length },
    (_, cell) => [cell, bonusSquareAt(cell, size, ruleset)] as const
  )
    .filter(([, bonus]) => bonus !== null)
    .filter(
      ([cell]) =>
        board[cell] === '.' &&
        neighbours(cell, size).some((i) => board[i] !== '.')
    );
  const index =
    crossings.length && bonuses.length ? Math.floor(progress / 2) : progress;
  const crossing = crossings[index % Math.max(1, crossings.length)];
  const bonusSquare = bonuses[index % Math.max(1, bonuses.length)];
  if (crossing !== undefined && (!bonusSquare || progress % 2 === 0)) {
    const square = cellName(crossing, size);
    return {
      topic: 'wordCross',
      mood: 'curious',
      quiet: true,
      message: t`A tile at ${square} can connect words across and down.`,
      cells: [square],
    };
  }
  if (bonusSquare) {
    const [cell, bonus] = bonusSquare;
    const square = cellName(cell, size);
    return {
      topic: 'wordBonus',
      mood: 'curious',
      quiet: true,
      message:
        bonus === 'TW' || bonus === 'DW'
          ? t`The bonus at ${square} multiplies the whole word.`
          : t`The bonus at ${square} boosts a high-value tile.`,
      cells: [square],
    };
  }
  return {
    topic: 'wordParallel',
    mood: 'curious',
    quiet: true,
    message: t`Laying a word beside another lets every crossing letter score.`,
  };
}

export function wordTilesCompanionTip(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  const game = decodePosition(position);
  if (!game || game.ended || game.turn !== seatOf(viewer, game.seats))
    return null;
  if (game.scoreless >= RULESET.scorelessTurnLimit - 2)
    return {
      topic: 'wordStall',
      mood: 'concerned',
      urgent: true,
      message:
        game.scoreless === RULESET.scorelessTurnLimit - 1
          ? t`One more scoreless turn ends the game. Check your leftover tiles.`
          : t`Two more scoreless turns end the game. Can you score with a short word?`,
    };
  if (boardTileCount(game.board) === 0)
    return {
      topic: 'wordStart',
      mood: 'pleased',
      message: t`Cover the center to double your first word. Save a vowel if you can.`,
    };
  if (game.bag < RULESET.exchangeMinimumBag)
    return game.bag === 0
      ? {
          topic: 'wordEndgame',
          mood: 'thinking',
          message: t`The bag is empty. Tiles left on your rack can cost you points.`,
        }
      : {
          topic: 'wordBag',
          mood: 'thinking',
          quiet: true,
          message: t`Too few tiles left to exchange. Play awkward letters soon.`,
        };
  return placementTip(game.board, game.scoreless, game.ruleset);
}

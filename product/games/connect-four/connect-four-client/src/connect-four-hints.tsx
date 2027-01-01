import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { CompanionSuggestion } from '@platform/turn-game-shared/game-companion';
import { type HintStep, hintArea } from '@platform/turn-game-shared/hint-area';
import {
  type ConnectFour,
  playStep,
} from '@product/connect-four-shared/connect-four';
import {
  type ConnectFourStep,
  formatRulesAction,
} from '@product/connect-four-shared/connect-four-steps';
import {
  legalSteps,
  winningSteps,
} from '@product/connect-four-shared/connect-four-variants';
import { connectFourColumnCell, opposingWins } from './connect-four-companion';

const AREA_COLUMNS = 3;

function coordinates(cell: number, columns: number) {
  assert.positiveInteger(columns, 'a winning line needs a board with columns');
  return { row: Math.floor(cell / columns), column: cell % columns };
}

export function winningClue(game: ConnectFour, step: ConnectFourStep): string {
  const cells = (playStep(game, step)?.winning ?? []).map((cell) =>
    coordinates(cell, game.columns)
  );
  const first = cells[0];
  if (first === undefined) return t`Can you win this round in one move?`;
  if (cells.every((cell) => cell.row === first.row))
    return t`You can win now. Look across row ${first.row + 1}, counting from the bottom.`;
  if (cells.every((cell) => cell.column === first.column))
    return t`You can win now. Which stack needs just one more disc?`;
  if (cells.length === game.connect)
    return t`You can win now. Trace the diagonals in both directions.`;
  return t`You can win now. Which move completes more than one line?`;
}

export function practiceArea(game: ConnectFour, column: number) {
  const columns = nearbyColumns(game, column);
  const from = present(columns[0], 'first candidate column') + 1;
  const to = present(columns.at(-1), 'last candidate column') + 1;
  return t`Look at columns ${from} to ${to}. What would each move let your opponent do?`;
}

function nearbyColumns(game: ConnectFour, column: number): readonly number[] {
  const playable = new Set(legalSteps(game).map((step) => step.column));
  const area = hintArea({
    around: [{ column, row: 0 }],
    columns: game.columns,
    rows: 1,
    across: AREA_COLUMNS,
    open: (squares) =>
      playable.size < 2 ||
      squares.filter((square) => playable.has(square.column)).length > 1,
  });
  return area.map((square) => square.column);
}

function areaStep(game: ConnectFour, column: number): HintStep {
  const columns = nearbyColumns(game, column);
  const from = present(columns[0], 'first hinted column') + 1;
  const to = present(columns.at(-1), 'last hinted column') + 1;
  const threats = opposingWins(game);
  const message =
    winningSteps(game).length > 0
      ? t`You can win this turn. Look at columns ${from} to ${to}.`
      : threats.some((step) => step.kind === 'pop')
        ? t`They can win with a pop. Look at columns ${from} to ${to}.`
        : threats.length > 0
          ? t`They can win next turn. Look at columns ${from} to ${to}.`
          : t`Your best move is in columns ${from} to ${to}.`;
  return { message, cells: columns.map(connectFourColumnCell) };
}

function columnStep(game: ConnectFour, column: number): HintStep {
  const number = column + 1;
  return {
    message:
      game.config.mode === 'pop-out'
        ? t`Look at column ${number}. Would you drop or pop there?`
        : t`Look at column ${number}. What would a disc there do?`,
    cells: [connectFourColumnCell(column)],
  };
}

export function connectFourHint(
  game: ConnectFour,
  best: ConnectFourStep,
  told: { readonly label: string; readonly reason: string }
): CompanionSuggestion {
  return {
    action: formatRulesAction(game.config, best),
    label: told.label,
    steps: [
      areaStep(game, best.column),
      columnStep(game, best.column),
      {
        message: `${told.label}. ${told.reason}`,
        cells: [connectFourColumnCell(best.column)],
      },
    ],
  };
}

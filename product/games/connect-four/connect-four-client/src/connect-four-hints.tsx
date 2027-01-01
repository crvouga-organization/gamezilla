import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import type { CompanionSuggestion } from '@platform/turn-game-shared/game-companion';
import { type HintStep, hintArea } from '@platform/turn-game-shared/hint-area';
import type { ConnectFour } from '@product/connect-four-shared/connect-four';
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

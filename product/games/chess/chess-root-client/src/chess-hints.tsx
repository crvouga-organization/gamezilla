import { t } from '@lingui/core/macro';
import type { CompanionSuggestion } from '@platform/turn-game-shared/game-companion';
import {
  type HintSquare,
  type HintStep,
  hintArea,
  hintSpan,
} from '@platform/turn-game-shared/hint-area';
import {
  type ChessSuggestion,
  suggestChessMove,
} from '@product/chess-companion-shared/companion-suggestion';
import { threatTo } from '@product/chess-companion-shared/threats';
import {
  firstTold,
  pieceName,
  purposeOf,
  quietIdea,
  tacticIdea,
} from '@product/chess-study-client/chess-move-words';

function threatIdea(position: string): string | null {
  const threat = threatTo(position);
  if (threat === null) return null;
  return threat.kind === 'mate'
    ? t`They're threatening checkmate. Stop that first.`
    : t`One of your pieces is in danger. Start there.`;
}

function mateIdea(moves: number): string {
  return moves === 1
    ? t`Checkmate is on the board. Can you spot it?`
    : t`There's a forced checkmate here. Start with your checks.`;
}

function ideaOf(position: string, found: ChessSuggestion): string {
  if (found.mate !== null) return mateIdea(found.mate);
  return (
    firstTold(found.merits, tacticIdea) ??
    threatIdea(position) ??
    firstTold(found.merits, quietIdea) ??
    t`Here's a nudge in the right direction.`
  );
}

const BOARD_SIZE = 8;
const FILES = 'abcdefgh';

function squareName({ column, row }: HintSquare): string {
  return `${FILES[column]}${row + 1}`;
}

function area({ from, movable }: ChessSuggestion): readonly string[] {
  return hintArea({
    around: [
      {
        column: FILES.indexOf(from.charAt(0)),
        row: Number(from.charAt(1)) - 1,
      },
    ],
    columns: BOARD_SIZE,
    rows: BOARD_SIZE,
    open: (squares) => {
      const inside = new Set(squares.map(squareName));
      return (
        movable.length < 2 ||
        movable.filter((square) => inside.has(square)).length > 1
      );
    },
  }).map(squareName);
}

function areaStep(position: string, found: ChessSuggestion): HintStep {
  const cells = area(found);
  const { left, right, low, high } = hintSpan(cells);
  return {
    message: `${ideaOf(position, found)} ${t`Look in the marked area: columns ${left} to ${right}, rows ${low} to ${high}.`}`,
    cells,
  };
}

export function suggestChess(position: string): CompanionSuggestion | null {
  return describeChessHint(position, suggestChessMove(position));
}

export function describeChessHint(
  position: string,
  found: ChessSuggestion | null
): CompanionSuggestion | null {
  if (found === null) return null;
  const piece = pieceName(found.piece);
  const move = t`Try ${found.san}.`;
  return {
    action: found.uci,
    label: found.san,
    steps: [
      areaStep(position, found),
      {
        message: t`Look at your ${piece} on ${found.from}.`,
        cells: [found.from],
      },
      {
        message: `${move} ${purposeOf(found.merits)}`.trim(),
        cells: [found.from, found.uci.slice(2, 4)],
      },
    ],
  };
}

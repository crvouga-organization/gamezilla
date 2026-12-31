import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { CompanionSuggestion } from '@platform/turn-game-shared/game-companion';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  type HintSquare,
  type HintStep,
  hintArea,
  hintSpan,
} from '@platform/turn-game-shared/hint-area';
import {
  decodeQuoridor,
  quoridorMustPass,
} from '@product/quoridor-shared/quoridor';
import type { QuoridorEvaluation } from '@product/quoridor-shared/quoridor-bot';
import { quoridorCenter } from '@product/quoridor-shared/quoridor-config';
import {
  type Quoridor,
  quoridorCell,
  quoridorCellName,
  quoridorConnected,
  quoridorDistance,
  quoridorGoal,
  quoridorWall,
} from '@product/quoridor-shared/quoridor-geometry';
import { pawnMoves } from '@product/quoridor-shared/quoridor-movement';
import { QUORIDOR_SIDES } from '@product/quoridor-shared/quoridor-rules';

function stepsText(steps: number): string {
  return steps === 1 ? t`1 step` : t`${steps} steps`;
}

function race(
  game: Quoridor,
  moves: readonly number[],
  start: number
): GameCompanionTip {
  const seat = game.turn;
  const own = quoridorDistance(game, seat);
  const jump = moves.find(
    (cell) =>
      !quoridorConnected(game.walls, start, cell, game.size) &&
      quoridorDistance(game, seat, cell) < own
  );
  if (jump !== undefined) {
    const landing = quoridorCellName(jump, game.size);
    return {
      topic: 'pathJump',
      mood: 'curious',
      message: t`You can jump to ${landing}. Does that shorten your route?`,
      cells: [landing],
    };
  }
  const rival = Math.min(
    ...game.pawns.map((_, i) =>
      i === seat ? Infinity : quoridorDistance(game, i)
    )
  );
  if ((game.remaining[seat] ?? 0) > 0 && (rival < own || !moves.length))
    return {
      topic: 'pathWalls',
      mood: 'thinking',
      quiet: true,
      message: moves.length
        ? t`Your route is ${stepsText(own)} while theirs is ${rival}. Check if a wall slows them more.`
        : t`No pawn step is open. Find the wall that slows them most.`,
    };
  return {
    topic: own < rival ? 'pathAhead' : own > rival ? 'pathBehind' : 'pathRace',
    mood: own < rival ? 'pleased' : 'calm',
    quiet: true,
    message: t`You're ${stepsText(own)} from the goal; closest rival is ${stepsText(rival)} away.`,
  };
}

function winningTip(game: Quoridor): GameCompanionTip {
  const hillCell = quoridorCellName(quoridorCenter(game.size), game.size);
  return {
    topic: 'pathWin',
    mood: 'delighted',
    urgent: true,
    message:
      game.mode === 'hill'
        ? t`You can reach the hill this turn. Check the route to ${hillCell}.`
        : game.mode === 'four'
          ? t`Your opposite edge is within reach. Which move wins the race?`
          : t`The far row is within reach. Which move wins the race?`,
    ...(game.mode === 'hill' ? { cells: [hillCell] } : {}),
  };
}

function pawnNearGoal(game: Quoridor, seat: number): number | undefined {
  return game.pawns.find(
    (_, i) =>
      i !== seat &&
      pawnMoves(game, i).some((cell) => quoridorGoal(game, i, cell))
  );
}

function dangerTip(game: Quoridor, seat: number): GameCompanionTip | null {
  const danger = pawnNearGoal(game, seat);
  if (danger === undefined) return null;
  const pawn = quoridorCellName(danger, game.size);
  return {
    topic: 'pathBlock',
    mood: 'alarmed',
    urgent: true,
    message: t`The pawn on ${pawn} has a winning move. Can you close that route?`,
    cells: [pawn],
  };
}

export function quoridorCompanionTip(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  let game: Quoridor;
  try {
    game = decodeQuoridor(position);
  } catch {
    return null;
  }
  const seat = game.turn;
  const start = game.pawns[seat];
  if (
    game.winner !== null ||
    start === undefined ||
    QUORIDOR_SIDES[seat] !== viewer ||
    quoridorMustPass(game)
  )
    return null;
  const moves = pawnMoves(game);
  if (moves.some((cell) => quoridorGoal(game, seat, cell)))
    return winningTip(game);
  return dangerTip(game, seat) ?? race(game, moves, start);
}

function ownPawn(game: Quoridor): number {
  return present(game.pawns[game.turn], 'the pawn to move');
}

function touched(game: Quoridor, action: string): readonly number[] {
  const wall = quoridorWall(action, game.size);
  if (wall === null) {
    const target = quoridorCell(action, game.size);
    return target === null ? [ownPawn(game)] : [ownPawn(game), target];
  }
  const corner = wall.y * game.size + wall.x;
  return [corner, corner + 1, corner + game.size, corner + game.size + 1];
}

function squareAt(cell: number, size: number): HintSquare {
  assert.positiveInteger(size, 'a hinted Quoridor board must have a size');
  return { column: cell % size, row: Math.floor(cell / size) };
}

function hintedArea(
  game: Quoridor,
  best: string,
  choices: readonly QuoridorEvaluation[]
): readonly string[] {
  const { size } = game;
  const squares = hintArea({
    around: touched(game, best).map((cell) => squareAt(cell, size)),
    columns: size,
    rows: size,
    open: (inside) => {
      const cells = new Set(
        inside.map(({ row, column }) => row * size + column)
      );
      const possible = choices.filter((choice) =>
        touched(game, choice.action).every((cell) => cells.has(cell))
      );
      return possible.length > 1;
    },
  });
  return squares.map(({ row, column }) =>
    quoridorCellName(row * size + column, size)
  );
}

function raceIdea(game: Quoridor, best: QuoridorEvaluation): string {
  if (best.win) return t`You can win this turn.`;
  if (pawnNearGoal(game, game.turn) !== undefined)
    return t`A rival is one step from winning.`;
  const own = quoridorDistance(game, game.turn);
  const nearest = Math.min(
    ...game.pawns.flatMap((_, seat) =>
      seat === game.turn ? [] : [quoridorDistance(game, seat)]
    )
  );
  if (own < nearest) return t`Your route is the shortest right now.`;
  if (own > nearest) return t`A rival has a shorter route than you.`;
  return t`The race is level.`;
}

function pieceStep(game: Quoridor, action: string): HintStep {
  if (quoridorWall(action, game.size) !== null)
    return {
      message: t`A wall belongs between the marked squares. Horizontal or vertical?`,
      cells: touched(game, action).map((cell) =>
        quoridorCellName(cell, game.size)
      ),
    };
  const pawn = quoridorCellName(ownPawn(game), game.size);
  return {
    message: t`Move your pawn from ${pawn}. Which way should it go?`,
    cells: [pawn],
  };
}

function moveCells(game: Quoridor, action: string): readonly string[] {
  const wall = quoridorWall(action, game.size);
  if (wall === null) return [action];
  const corner = wall.y * game.size + wall.x;
  const beside = wall.direction === 'h' ? corner + 1 : corner + game.size;
  return [corner, beside].map((cell) => quoridorCellName(cell, game.size));
}

export function quoridorHint(
  game: Quoridor,
  choices: readonly QuoridorEvaluation[],
  told: { readonly label: string; readonly reason: string }
): CompanionSuggestion {
  const best = present(choices[0], 'a hinted Quoridor position has a move');
  const { action } = best;
  const answer = { action, label: told.label };
  if (action === 'pass')
    return {
      ...answer,
      steps: [
        {
          message: told.reason,
          cells: [quoridorCellName(ownPawn(game), game.size)],
        },
      ],
    };
  const cells = hintedArea(game, action, choices);
  const { left, right, low, high } = hintSpan(cells);
  return {
    ...answer,
    steps: [
      {
        message: `${raceIdea(game, best)} ${t`Look in the marked area: columns ${left} to ${right}, rows ${low} to ${high}.`}`,
        cells,
      },
      pieceStep(game, action),
      {
        message: `${told.label}. ${told.reason}`,
        cells: moveCells(game, action),
      },
    ],
  };
}

import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import {
  type GameSide,
  TWO_PLAYER_SIDES,
} from '@platform/turn-game-shared/game-rules';
import {
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  landingCell,
  legalColumns,
  winningDrops,
} from '@product/connect-four-shared/connect-four';
import { maxMovesPerRound } from '@product/connect-four-shared/connect-four-config';
import type { ConnectFourStep } from '@product/connect-four-shared/connect-four-steps';
import { winningSteps } from '@product/connect-four-shared/connect-four-variants';

export function connectFourColumnCell(column: number): string {
  return `column-${column}`;
}

export function opposingWins(game: ConnectFour): readonly ConnectFourStep[] {
  if (game.roundMoves + 1 >= maxMovesPerRound(game)) return [];
  return winningSteps({ ...game, turn: game.turn === 1 ? 2 : 1 });
}

function blockMessage(
  game: ConnectFour,
  first: ConnectFourStep,
  several: boolean
) {
  const column = first.column + 1;
  if (game.config.mode === 'pop-out') {
    if (several)
      return t`They have several winning moves. Check which lines would shift after a pop.`;
    return first.kind === 'pop'
      ? t`They can win by popping column ${column}. Which discs would fall?`
      : t`They can win by dropping in column ${column}. Can you break their line?`;
  }
  if (several)
    return t`They have two winning drops. One disc cannot cover both.`;
  return game.connect === 5
    ? t`They can make five in column ${column}. Can you block it?`
    : t`They can make four in column ${column}. Can you get there first?`;
}

function opportunities(game: ConnectFour): GameCompanionTip {
  let risky: number | undefined;
  let threat: number | undefined;
  for (const column of legalColumns(game)) {
    const next = dropDisc(game, column);
    if (!next) continue;
    if (winningDrops(next).length > 0) {
      risky ??= column + 1;
      continue;
    }
    const wins = winningDrops(next, game.turn);
    if (wins.length >= 2) {
      return {
        topic: 'discFork',
        mood: 'delighted',
        message: t`One drop sets up two wins. Can you find both landing spots?`,
      };
    }
    if (wins.length > 0) threat ??= column;
  }
  if (risky !== undefined)
    return {
      topic: 'discSupport',
      mood: 'concerned',
      quiet: true,
      message: t`Column ${risky} lets them win right on top of your disc.`,
      cells: [connectFourColumnCell(risky - 1)],
    };
  if (threat !== undefined) {
    const target = threat + 1;
    return {
      topic: 'discThreat',
      mood: 'curious',
      quiet: true,
      message: t`Column ${target} creates a direct threat they have to answer.`,
      cells: [connectFourColumnCell(threat)],
    };
  }
  return building(game);
}

function building(game: ConnectFour): GameCompanionTip {
  assert.positiveInteger(
    game.columns,
    'connect four board requires positive column count'
  );
  const center = Math.floor(game.columns / 2);
  const landing = landingCell(game, center);
  if (landing !== null) {
    const row = Math.floor(landing / game.columns) + 1;
    return {
      topic: 'discCenter',
      mood: 'curious',
      quiet: true,
      message:
        game.connect === 5
          ? t`Build toward the middle to keep more lines of five open.`
          : landing === center
            ? t`The middle column connects the most fours. Good place to build.`
            : t`The center column reaches row ${row} and opens both diagonals.`,
      cells: [connectFourColumnCell(center)],
    };
  }
  return {
    topic: 'discBuild',
    mood: 'thinking',
    quiet: true,
    message: t`Look along the diagonals for squares you can connect.`,
  };
}

export function connectFourCompanionTip(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  let game: ConnectFour;
  try {
    game = decodeConnectFour(position);
  } catch {
    return null;
  }
  if (game.result !== 0 || TWO_PLAYER_SIDES[game.turn - 1] !== viewer)
    return null;
  const wins = winningSteps(game);
  if (wins.length > 0)
    return {
      topic: 'discWin',
      mood: 'delighted',
      urgent: true,
      message: wins.some((step) => step.kind === 'pop')
        ? t`You can win with a pop. Which bottom disc would bring your line together?`
        : t`You can win now. Find the gap where a disc can land.`,
    };
  const threats = opposingWins(game);
  const first = threats[0];
  if (first)
    return {
      topic: 'discBlock',
      mood: 'alarmed',
      urgent: true,
      message: blockMessage(game, first, threats.length > 1),
      cells: [
        ...new Set(threats.map((step) => connectFourColumnCell(step.column))),
      ],
    };
  if (game.config.mode === 'pop-out')
    return {
      topic: 'discBuild',
      mood: 'thinking',
      quiet: true,
      message:
        game.roundMoves + 1 >= maxMovesPerRound(game)
          ? t`Last move of the round. Avoid giving them a line when the discs fall.`
          : t`Check both colors after a pop. Every disc above the bottom one moves down a row.`,
    };
  return opportunities(game);
}

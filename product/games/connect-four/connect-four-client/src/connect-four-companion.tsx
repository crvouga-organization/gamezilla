import {
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  landingCell,
  legalColumns,
  winningDrops,
} from '@libs/connect-four-shared-ts/connect-four';
import { t } from '@lingui/core/macro';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  type GameSide,
  TWO_PLAYER_SIDES,
} from '@pkgs/turn-game-shared-ts/game-rules';

export function connectFourColumnCell(column: number): string {
  return `column-${column}`;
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
  if (game.config.mode === 'pop-out')
    return {
      topic: 'discBuild',
      mood: 'thinking',
      quiet: true,
      message: t`Check both colors after a pop. Every disc above the bottom one moves down a row.`,
    };
  if (winningDrops(game).length > 0)
    return {
      topic: 'discWin',
      mood: 'delighted',
      urgent: true,
      message: t`You can win now. Find the gap where a disc can land.`,
    };
  const threats = winningDrops(game, game.turn === 1 ? 2 : 1);
  const first = threats[0];
  if (first !== undefined) {
    const column = first + 1;
    return {
      topic: 'discBlock',
      mood: 'alarmed',
      urgent: true,
      message:
        threats.length > 1
          ? t`They have two winning drops. One disc cannot cover both.`
          : game.connect === 5
            ? t`They can make five in column ${column}. Can you block it?`
            : t`They can make four in column ${column}. Can you get there first?`,
      cells: threats.map((column) => connectFourColumnCell(column)),
    };
  }
  return opportunities(game);
}

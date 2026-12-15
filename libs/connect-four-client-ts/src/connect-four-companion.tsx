import {
  COLUMNS,
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  landingCell,
  legalColumns,
  winningDrops,
} from '@libs/connect-four-shared-ts/connect-four';
import { t } from '@lingui/core/macro';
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
    threat ??= wins[0];
  }
  if (risky !== undefined)
    return {
      topic: 'discSupport',
      mood: 'concerned',
      message: t`A disc in column ${risky} lets them win on top of it.`,
      cells: [connectFourColumnCell(risky - 1)],
    };
  if (threat !== undefined) {
    const target = threat + 1;
    return {
      topic: 'discThreat',
      mood: 'curious',
      message: t`Which drop would force them to defend column ${target} next?`,
      cells: [connectFourColumnCell(threat)],
    };
  }
  return building(game);
}

function building(game: ConnectFour): GameCompanionTip {
  const center = Math.floor(COLUMNS / 2);
  const landing = landingCell(game, center);
  if (landing !== null) {
    const row = Math.floor(landing / COLUMNS) + 1;
    return {
      topic: 'discCenter',
      mood: 'curious',
      message:
        landing === center
          ? t`The middle column touches every horizontal four. Can you build from it?`
          : t`A center drop reaches row ${row} from the bottom. Trace both diagonals through it.`,
      cells: [connectFourColumnCell(center)],
    };
  }
  return {
    topic: 'discBuild',
    mood: 'thinking',
    message: t`Trace a diagonal. Which empty squares still need support?`,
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
          : t`They can make four in column ${column}. Can you get there first?`,
      cells: threats.map((column) => connectFourColumnCell(column)),
    };
  }
  return opportunities(game);
}

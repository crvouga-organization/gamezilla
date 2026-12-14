import {
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  legalColumns,
  winningDrops,
} from '@libs/connect-four-shared-ts/connect-four';
import { t } from '@lingui/core/macro';
import type { GameCoachTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  type GameSide,
  TWO_PLAYER_SIDES,
} from '@pkgs/turn-game-shared-ts/game-rules';

function opportunities(game: ConnectFour): GameCoachTip {
  let risky: number | undefined;
  for (const column of legalColumns(game)) {
    const next = dropDisc(game, column);
    if (!next) continue;
    if (winningDrops(next).length > 0) {
      risky ??= column + 1;
    } else if (winningDrops(next, game.turn).length >= 2) {
      return {
        topic: 'discFork',
        mood: 'delighted',
        message: t`One drop sets up two wins. Can you find both landing spots?`,
      };
    }
  }
  if (risky !== undefined)
    return {
      topic: 'discSupport',
      mood: 'concerned',
      message: t`A disc in column ${risky} lets them win on top of it.`,
    };
  if (game.moves.length < 4)
    return {
      topic: 'discCenter',
      mood: 'curious',
      message: t`The middle column touches every horizontal four. Can you build from it?`,
    };
  return {
    topic: 'discSupport',
    mood: 'thinking',
    message: t`Trace a diagonal. Which empty squares still need support?`,
  };
}

export function connectFourCoachTip(
  position: string,
  viewer: GameSide
): GameCoachTip | null {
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
    };
  }
  return opportunities(game);
}

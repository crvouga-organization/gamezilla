import {
  connectFourEndingReason,
  decodeConnectFour,
} from '@libs/connect-four-shared-ts/connect-four';
import { connectFourCues } from '@libs/connect-four-shared-ts/connect-four-cues';
import type { GameClientPresentation } from '@libs/game-menu-client-ts/game-client';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { connectFourCompanionTip } from './connect-four-companion';
import {
  ConnectFourAnalysisBoard,
  ConnectFourGameBoard,
  connectFourFrame,
  connectFourHistoryVariant,
} from './connect-four-frame';

export { ConnectFourGameBoard };

function endingDescription(reason: string) {
  const descriptions: Readonly<Record<string, string>> = {
    'four in a row': t`Four in a row.`,
    'five in a row': t`Five in a row.`,
    'match series': t`Match series won.`,
    'full board': t`The board filled up without a winning line.`,
    'move limit': t`Move limit reached. Game drawn.`,
    'round limit': t`Round limit reached. Series drawn.`,
  };
  return descriptions[reason];
}

function rulesDrawDescription(position: string): string | undefined {
  try {
    const game = decodeConnectFour(position);
    if (game.result !== 3) return undefined;
    const reason = connectFourEndingReason(game);
    return reason ? endingDescription(reason) : undefined;
  } catch {
    return undefined;
  }
}

export const connectFourPresentation: GameClientPresentation = {
  Study: deferredComponent(
    () => import('./connect-four-rematch'),
    'ConnectFourRematch'
  ),
  canFlip: false,
  companionTip: connectFourCompanionTip,
  companion: async () =>
    (await import('./connect-four-review')).connectFourCompanion,
  cues: connectFourCues,
  name: () => t`Connect Four`,
  ruleReminder: () => t`Four in a row counts across, down, or diagonally.`,
  goal: () => t`Line up four discs in a row before your opponent does.`,
  Board: ConnectFourGameBoard,
  AnalysisBoard: ConnectFourAnalysisBoard,
  sideLabel: (side) => (side === 'white' ? t`Red circle` : t`Yellow diamond`),
  historyPositionKey(position) {
    const game = decodeConnectFour(position);
    return JSON.stringify([
      game.config,
      game.turn,
      game.board,
      game.round,
      game.roundMoves,
      game.scores,
      game.result,
    ]);
  },
  historyVariant: connectFourHistoryVariant,
  moveHeading: () => t`Column`,
  frame: connectFourFrame,
  endingDescription,
  rulesDrawDescription,
  timeoutDrawDescription: (side) => {
    const flagged = side === 'white' ? t`Red circle` : t`Yellow diamond`;
    return t`${flagged} ran out of time, but the other side cannot win.`;
  },
  endingLabel: (reason) => {
    if (reason === 'four in a row') return t`four in a row`;
    if (reason === 'five in a row') return t`five in a row`;
    if (reason === 'match series') return t`match series`;
    if (reason === 'round limit') return t`round limit`;
    if (reason === 'move limit') return t`move limit`;
    return t`full board`;
  },
};

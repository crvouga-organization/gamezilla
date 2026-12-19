import { decodeConnectFour } from '@libs/connect-four-shared-ts/connect-four';
import { connectFourCues } from '@libs/connect-four-shared-ts/connect-four-cues';
import type { GameClientPresentation } from '@libs/game-menu-client-ts/game-client';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { connectFourCompanionTip } from './connect-four-companion';
import { ConnectFourGameBoard, connectFourFrame } from './connect-four-frame';

export { ConnectFourGameBoard };

const fullBoard = () => t`The board filled up without a winning line.`;

function filledUp(position: string): boolean {
  try {
    return decodeConnectFour(position).result === 3;
  } catch {
    return false;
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
  sideLabel: (side) => (side === 'white' ? t`Red circle` : t`Yellow diamond`),
  moveHeading: () => t`Column`,
  frame: connectFourFrame,
  endingDescription: (reason) => {
    const descriptions: Readonly<Record<string, string>> = {
      'four in a row': t`Four in a row.`,
      'five in a row': t`Five in a row.`,
      'match series': t`Match series won.`,
      'full board': fullBoard(),
      'move limit': t`Move limit reached. Game drawn.`,
    };
    return descriptions[reason];
  },
  rulesDrawDescription: (position) =>
    filledUp(position) ? fullBoard() : undefined,
  timeoutDrawDescription: (side) => {
    const flagged = side === 'white' ? t`Red circle` : t`Yellow diamond`;
    return t`${flagged} ran out of time, but the other side cannot win.`;
  },
  endingLabel: (reason) => {
    if (reason === 'four in a row') return t`four in a row`;
    if (reason === 'five in a row') return t`five in a row`;
    if (reason === 'match series') return t`match series`;
    if (reason === 'move limit') return t`move limit`;
    return t`full board`;
  },
};

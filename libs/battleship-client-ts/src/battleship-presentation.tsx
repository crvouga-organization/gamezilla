import { boardFor, CLASSIC } from '@libs/battleship-shared-ts/battleship-board';
import { battleshipCues } from '@libs/battleship-shared-ts/battleship-cues';
import {
  BATTLESHIP_REASON,
  readBattleshipPosition,
} from '@libs/battleship-shared-ts/battleship-position';
import { modeBase } from '@libs/battleship-shared-ts/battleship-salvo';
import { isNoTouch } from '@libs/battleship-shared-ts/battleship-spacing';
import type { GameClientPresentation } from '@libs/game-menu-client-ts/game-client';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { battleshipCompanionTip } from './battleship-companion';
import { sideName } from './battleship-copy';
import { battleshipFrame } from './battleship-frame';

const BattleshipBoard = deferredComponent(
  () => import('./battleship-board'),
  'BattleshipBoard'
);
const BattleshipSetupBoard = deferredComponent(
  () => import('./battleship-setup-board'),
  'BattleshipSetupBoard'
);

function turnLabel(mode?: string) {
  switch (modeBase(mode)) {
    case 'combo':
      return t`Arcade · play again on a hit`;
    case 'streak':
      return t`Play again on a hit`;
    case 'arcade':
      return t`Arcade · one round per turn`;
    case 'salvo':
      return t`Salvo`;
    case 'salvo-arcade':
      return t`Arcade · Salvo`;
    case 'drops':
      return t`Drops · one round per turn`;
    case 'streak-drops':
      return t`Drops · play again on a hit`;
    case 'salvo-drops':
      return t`Drops · Salvo`;
    default:
      return t`Classic`;
  }
}

export const battleshipPresentation: GameClientPresentation = {
  canFlip: false,
  companionTip: battleshipCompanionTip,
  companion: async () =>
    (await import('./battleship-companion')).battleshipCompanion,
  cues: battleshipCues,
  name: () => t`Battleship`,
  ruleReminder: () =>
    t`A hit marks one square. Find every square to sink the ship.`,
  goal: () => t`Hide your fleet, then sink every ship of theirs first.`,
  Board: BattleshipBoard,
  SetupBoard: BattleshipSetupBoard,
  sideLabel: sideName,
  historyVariant(position) {
    const battle = readBattleshipPosition(position);
    if (!battle) return '';
    const parts = [turnLabel(battle.mode)];
    if (isNoTouch(battle.mode)) parts.push(t`No touching`);
    const board = boardFor(battle.mode);
    if (board !== CLASSIC) {
      const { size } = board;
      const lengths = board.ships.map((ship) => ship.length).join('–');
      parts.push(t`${size}×${size} · ${lengths}`);
    }
    return parts.join(' · ');
  },
  frame: battleshipFrame,
  endingDescription: (reason) => {
    const descriptions: Readonly<Record<string, string>> = {
      [BATTLESHIP_REASON]: t`Sank the whole fleet.`,
    };
    return descriptions[reason];
  },
  timeoutDrawDescription: (side) => {
    const flagged = sideName(side);
    return t`${flagged} ran out of time, but the other side cannot win.`;
  },
  endingLabel: (reason) =>
    reason === BATTLESHIP_REASON ? t`fleet sunk` : reason,
};

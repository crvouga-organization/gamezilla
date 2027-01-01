import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { boardFor, CLASSIC } from '@product/battleship-shared/battleship-board';
import { battleshipCues } from '@product/battleship-shared/battleship-cues';
import { readBattleshipPosition } from '@product/battleship-shared/battleship-position';
import { modeBase } from '@product/battleship-shared/battleship-salvo';
import { isNoTouch } from '@product/battleship-shared/battleship-spacing';
import { BATTLESHIP_REASON } from '@product/battleship-shared/shot-codec';
import type { GameClientPresentation } from '@product/game-menu-client/game-client';
import { battleshipCompanionTip } from './battleship-companion';
import { sideName } from './battleship-copy';
import { battleshipFrame, DeferredBattleshipBoard } from './battleship-frame';

const BattleshipSetupBoard = deferredComponent(
  () => import('./battleship-setup-board'),
  'BattleshipSetupBoard'
);

export function loadBattleshipBoards() {
  return Promise.all([
    DeferredBattleshipBoard.preload(),
    BattleshipSetupBoard.preload(),
  ]);
}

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
  publicHistoryPosition: (position) => position.split('~', 1)[0] ?? '',
  canFlip: false,
  companionTip: battleshipCompanionTip,
  companion: async () =>
    (await import('./battleship-companion')).battleshipCompanion,
  cues: battleshipCues,
  name: () => t`Battleship`,
  ruleReminder: () =>
    t`A hit marks one square. Find every square to sink the ship.`,
  goal: () => t`Hide your fleet, then sink every ship of theirs first.`,
  Board: DeferredBattleshipBoard,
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

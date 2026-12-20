import type { GameClientPresentation } from '@libs/game-menu-client-ts/game-client';
import { heartsCues } from '@libs/hearts-shared-ts/hearts-cues';
import {
  decodeHearts,
  positionRules,
} from '@libs/hearts-shared-ts/hearts-position';
import { HEARTS_REASON } from '@libs/hearts-shared-ts/hearts-rules';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { heartsCompanionTip } from './hearts-companion';
import { heartsRefusal, heartsSeatName } from './hearts-copy';
import { heartsFrame, heartsHistoryVariant } from './hearts-frame';

const HeartsBoard = deferredComponent(
  () => import('./hearts-board'),
  'HeartsBoard'
);

function everyScoreLevel(position: string): boolean {
  const decoded = decodeHearts(position);
  if (decoded?.phase !== 'done') return false;
  return decoded.scores.every((score) => score === decoded.scores[0]);
}

function drawTargetDescription(position: string): string {
  const decoded = decodeHearts(position);
  const rules = decoded && positionRules(decoded);
  if (rules?.target)
    return t`The table reached its target with all four scores tied.`;
  const format = rules?.format;
  if (format === 'single') return t`All four scores are tied after one deal.`;
  if (format === 'spot')
    return t`A score reached 500 with every player on the same score.`;
  if (format === 'quick')
    return t`A score reached 50 with every player on the same score.`;
  return t`A score reached 100 with every player on the same score.`;
}

export const heartsPresentation: GameClientPresentation = {
  canFlip: false,
  companionTip: heartsCompanionTip,
  cues: heartsCues,
  name: () => t`Hearts`,
  ruleReminder: () => t`Follow the suit that was led if you can.`,
  goal: () =>
    t`Avoid the hearts and the queen of spades. The lowest score wins.`,
  Board: HeartsBoard,
  sideLabel: heartsSeatName,
  frame: heartsFrame,
  historyVariant: heartsHistoryVariant,
  endingDescription: (reason) => {
    if (reason === 'target score')
      return t`The table reached its target. The lowest score wins.`;
    if (reason === 'single deal')
      return t`All 13 tricks are complete. The lowest score wins.`;
    if (reason === 'spot score')
      return t`A score reached 500, and the lowest score wins.`;
    if (reason === 'quick score')
      return t`A score reached 50, and the lowest score wins.`;
    return reason === HEARTS_REASON
      ? t`A score reached 100, and the lowest score wins.`
      : undefined;
  },
  rulesDrawDescription: (position) =>
    everyScoreLevel(position) ? drawTargetDescription(position) : undefined,
  timeoutDrawDescription: (side) => {
    const flagged = heartsSeatName(side);
    return t`${flagged} ran out of time. The game is a draw.`;
  },
  endingLabel: (reason) =>
    reason === HEARTS_REASON ||
    reason === 'target score' ||
    reason === 'single deal' ||
    reason === 'spot score' ||
    reason === 'quick score'
      ? t`the lowest score`
      : reason,
  refusalDescription: heartsRefusal,
};

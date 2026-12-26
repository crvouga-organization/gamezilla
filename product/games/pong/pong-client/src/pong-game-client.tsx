import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { pongCues } from '@product/pong-shared/pong-cues';
import { pongGameShared } from '@product/pong-shared/pong-game';
import { pongCompanionTip } from './pong-companion';
import { pongFrame, readPosition } from './pong-frame';
import { pongLesson } from './pong-lesson';
import { pongSettings } from './pong-settings';
import { pongStatus } from './pong-status';

const PongBoard = deferredComponent(() => import('./pong-board'), 'PongBoard');

function choiceLabel(
  group: Extract<GameOptionGroup<unknown>, { kind: 'choice' }>,
  value: string
) {
  if (group.id === 'powers' && value === 'standard') return group.label();
  const label = group.options.find((option) => option.value === value)?.label();
  if (!label) return '';
  return group.id === 'paddle' ||
    (group.id === 'acceleration' && value === 'fast')
    ? t`${group.label()} (${label})`
    : label;
}

function historyVariant(position: string): string {
  if (!readPosition(position)) return '';
  const parts = [pongFrame.target?.(position)];
  for (const group of pongFrame.options) {
    if (group.kind !== 'choice') continue;
    const value = group.read(position);
    if (value === group.default) continue;
    if (group.id === 'scoring' && value !== 'rally') continue;
    parts.push(choiceLabel(group, value));
  }
  return parts.filter(Boolean).join(' · ');
}

export const pongGameClient = defineGameClient({
  shared: pongGameShared,
  title: 'Pong',
  caption: 'Keep the rally alive with friends or bots',
  subtitle: () => <Trans>Two paddles. One ball. Every return counts.</Trans>,
  lesson: pongLesson,
  settings: pongSettings,
  presentation: {
    name: () => t`Pong`,
    ruleReminder: () => t`Move your paddle up or down to return the ball.`,
    goal: () => t`Get the ball past the other paddle to score.`,
    canFlip: false,
    companionTip: pongCompanionTip,
    cues: pongCues,
    Board: PongBoard,
    sideLabel: (side) => (side === 'white' ? t`Left` : t`Right`),
    frame: pongFrame,
    historyVariant,
    teamResultLabel: (position) => {
      const state = readPosition(position);
      return state?.phase === 'completed' &&
        state.variant?.scoring === 'survival'
        ? t`Team result`
        : undefined;
    },
    rulesDrawDescription: (position) => {
      const state = readPosition(position);
      if (state?.phase !== 'completed' || state.variant?.scoring !== 'survival')
        return undefined;
      return pongStatus(state, undefined);
    },
    endingDescription: (reason) => {
      if (reason === 'shared lives exhausted')
        return t`The team ran out of shared lives.`;
      return reason === 'score target'
        ? t`The score target was reached.`
        : undefined;
    },
    endingLabel: (reason) => {
      if (reason === 'shared lives exhausted') return t`out of shared lives`;
      return reason === 'score target' ? t`score target` : reason;
    },
  },
});

import { plural, t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import { pongConfig } from '@product/pong-shared/pong-config';
import {
  otherPongSide,
  type PongSide,
  type PongState,
} from '@product/pong-shared/pong-state';
import {
  pointValue,
  suddenDeathTarget,
} from '@product/pong-shared/pong-variant';
import { nextPointWins, variantTip } from './pong-variant';

const config = pongConfig();

type PongServeViewer = {
  readonly name: (side: PongSide) => string;
  readonly own: PongSide | undefined;
  readonly banner: 'full' | 'count';
};

export type PongStatusViewer = {
  readonly name?: ((side: PongSide) => string) | undefined;
  readonly own?: PongSide | undefined;
  readonly banner?: 'full' | 'count' | undefined;
};

const sideName = (side: PongSide): string =>
  side === 'left' ? t`Left` : t`Right`;

export function pongStatus(
  state: PongState,
  controls: GameSimulationControls | undefined,
  viewer: PongStatusViewer = {}
): string {
  if (state.phase === 'completed') return recap(state);
  if (controls?.stale) return t`Reconnecting…`;
  if (controls?.paused) return t`Paused while a player returns`;
  if (state.phase === 'countdown')
    return serveStatus(state, {
      name: viewer.name ?? sideName,
      own: viewer.own,
      banner: viewer.banner ?? 'full',
    });
  return t`Keep the ball in play`;
}

function serveStatus(state: PongState, viewer: PongServeViewer): string {
  assert.positive(config.tickRate, 'pong tick rate must be positive');
  const { name, own, banner } = viewer;
  if (banner === 'count')
    return t`Serve in ${Math.ceil(state.countdown / config.tickRate)}`;
  if (state.variant?.scoring === 'survival') {
    const lives = plural(state.targetScore - state.feedback.points, {
      one: '# shared life',
      other: '# shared lives',
    });
    return t`${lives} · Serve in ${Math.ceil(state.countdown / config.tickRate)}`;
  }
  const points = state.score.left + state.score.right;
  const scorer = points > 0 ? otherPongSide(state.servingToward) : null;
  const value = pointValue(state);
  const point =
    scorer === null
      ? variantTip(state)
      : value === 1
        ? t`${name(scorer)} scored`
        : t`${name(scorer)} scored ${value}`;
  return [
    point,
    matchPointLabel(state, scorer, name, own),
    t`Serve in ${Math.ceil(state.countdown / config.tickRate)}`,
  ]
    .filter((part) => part !== undefined)
    .join('\n');
}

function matchPointLabel(
  state: PongState,
  scorer: PongSide | null,
  name: (side: PongSide) => string,
  own: PongSide | undefined
): string | undefined {
  if (state.variant?.scoring === 'deuce')
    return nextPointWins(state) ? t`Match point` : undefined;
  const near = (side: PongSide) =>
    state.targetScore > 1 && state.score[side] === state.targetScore - 1;
  if (!near('left') && !near('right')) return undefined;
  if (near('left') && near('right')) return t`Match point`;
  const holder = near('left') ? 'left' : 'right';
  if (holder === scorer) return t`Match point`;
  return holder === own ? t`Your match point` : t`Match point: ${name(holder)}`;
}

function decidingRally(state: PongState): string | undefined {
  const { score, variant } = state;
  if (variant?.scoring === 'deuce') {
    const margin = Math.abs(score.left - score.right);
    return margin === 1
      ? t`Sudden death at ${suddenDeathTarget(state)}`
      : t`Won by ${margin} points`;
  }
  const rally = variant?.rally ?? state.stats?.rally;
  if (rally === undefined) return undefined;
  const returns = plural(rally, { one: '# return', other: '# returns' });
  if (variant?.scoring !== 'rally') return t`Last rally · ${returns}`;
  const points = plural(pointValue(state), {
    one: '# point',
    other: '# points',
  });
  return t`Last rally · ${returns} for ${points}`;
}

function competitiveStats(state: PongState): string | undefined {
  const { stats, feedback } = state;
  const rallies = feedback.points;
  if (!stats || rallies <= 0) return undefined;
  const attempts = feedback.paddles + rallies;
  assert.positive(attempts, 'competitive stats attempts must be positive');
  const saves = Math.round((100 * feedback.paddles) / attempts);
  const serves = Math.round((100 * stats.serveWins) / rallies);
  return [
    t`Both players · ${saves}% saves (${feedback.paddles}/${attempts})`,
    t`${serves}% serve wins (${stats.serveWins}/${rallies})`,
    saves < 65
      ? t`Recover toward center after each return.`
      : t`Aim with the paddle edge to open sharper angles.`,
  ].join('\n');
}

function recap(state: PongState): string {
  const best = state.variant?.best ?? state.stats?.best;
  const total = state.feedback.paddles;
  if (state.variant?.scoring === 'survival') {
    const together = plural(total, {
      one: '# return together',
      other: '# returns together',
    });
    return t`Out of shared lives. ${together} · Best rally ${state.variant.best}`;
  }
  const title = t`Final score ${state.score.left}–${state.score.right}`;
  const rallies =
    best === undefined
      ? undefined
      : t`Total returns ${total} · Best rally ${best}`;
  return [title, decidingRally(state), rallies, competitiveStats(state)]
    .filter(Boolean)
    .join('\n');
}

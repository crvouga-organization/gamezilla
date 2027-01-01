import { plural, t } from '@lingui/core/macro';
import type { Arcade } from '@product/pong-shared/pong-arcade';
import {
  arenaRests,
  type PongArena,
  pongArenaGeometry,
} from '@product/pong-shared/pong-arena';
import type { PongConfig } from '@product/pong-shared/pong-config';
import type { PongState } from '@product/pong-shared/pong-state';
import {
  type PongVariant,
  pointValue,
  suddenDeathTarget,
  winsPointTarget,
} from '@product/pong-shared/pong-variant';

type Kind = NonNullable<Arcade['active']>;
function powerLabel(kind: Kind) {
  return {
    split: t`Multi-ball`,
    giant: t`Giant paddle`,
    shrink: t`Shrink rival`,
    surge: t`Speed surge`,
    slow: t`Slow motion`,
    curve: t`Super spin`,
    magnet: t`Catch and aim`,
    shield: t`Goal shield`,
    ghost: t`Ghost ball`,
    smash: t`Power smash`,
  }[kind];
}

import { createMemo } from 'solid-js';

export function createObstacles(
  variant: () => PongState['variant'],
  rules: () => PongConfig
) {
  const arena = createMemo(() => variant()?.arena);
  const tick = createMemo(() => variant()?.arenaTick ?? 0);
  const resting = createMemo(() => arenaRests(variant()?.obstacles ?? 0));
  return createMemo(() => {
    const name = arena();
    if (name === undefined || name === 'classic') return undefined;
    return { ...pongArenaGeometry(name, rules(), tick()), resting: resting() };
  });
}

function livesText(lives: number): string {
  return plural(lives, { one: '# life', other: '# lives' });
}

export function matchGoal(state: PongState): string {
  if (state.variant?.scoring === 'deuce')
    return t`To ${state.targetScore}, win by 2 · cap ${suddenDeathTarget(state)}`;
  if (state.variant?.scoring === 'survival')
    return t`Endless rally · ${livesText(state.targetScore)}`;
  return t`First to ${state.targetScore}`;
}

function arenaTip(arena: PongArena | undefined): string | undefined {
  switch (arena) {
    case 'bumpers':
      return t`Pinball bumpers ricochet and speed up the ball.`;
    case 'portals':
      return t`Warp portals carry the ball across the court.`;
    case 'barriers':
      return t`Time your shots through the moving walls.`;
    case 'vortex':
      return t`The center vortex bends every shot through mid-court.`;
    default:
      return undefined;
  }
}

export function variantTip(state: PongState): string | undefined {
  const variant = state.variant;
  if (!variant) return undefined;
  if (variant.scoring === 'rally') return t`2 returns → ×2\n4 returns → ×3`;
  if (variant.scoring === 'survival')
    return t`Every return ramps the speed. Keep the rally alive.`;
  const courtTip = arenaTip(variant.arena);
  if (courtTip !== undefined) return courtTip;
  if (variant.superSpin) return t`Sweep at contact for heavy super-spin curve.`;
  if (variant.spin) return t`Move at contact to curve the ball.`;
  return undefined;
}

function deuceLine(state: PongState): string {
  const { left, right } = state.score;
  if (Math.min(left, right) < state.targetScore - 1)
    return t`To ${state.targetScore} · Cap ${suddenDeathTarget(state)}`;
  if (left === right)
    return left === suddenDeathTarget(state) - 1 ? t`Sudden death` : t`Deuce`;
  return left > right ? t`Advantage left` : t`Advantage right`;
}

export function flightSummary(state: PongState): string {
  const stats = state.stats;
  if (!stats) return '';
  return state.variant?.arcade
    ? t`Pickups ${stats.collected} · Peak ${stats.peak} units/s`
    : t`Peak ${stats.peak} units/s`;
}

function stakes(state: PongState): string {
  const variant = state.variant;
  if (state.phase === 'completed') return flightSummary(state);
  if (!variant) {
    const stats = state.stats ?? { rally: 0, best: 0 };
    return t`Rally ${stats.rally} · Best ${stats.best}`;
  }
  if (variant.scoring === 'survival')
    return t`${livesText(state.targetScore - state.feedback.points)} · Rally ${variant.rally}`;
  if (variant.scoring === 'deuce') return deuceLine(state);
  if (variant.scoring === 'rally')
    return t`Rally ${variant.rally} · ×${pointValue(state)}`;
  return t`Rally ${variant.rally} · Best ${variant.best}`;
}

function sameDisplay(a: PongState, b: PongState): boolean {
  if (
    a.phase !== b.phase ||
    a.phase === 'completed' ||
    !sameRallyStats(a, b) ||
    a.variant?.arcade !== b.variant?.arcade
  )
    return false;
  if (!a.variant || !b.variant) return a.variant === b.variant;
  return (
    a.score.left === b.score.left &&
    a.score.right === b.score.right &&
    a.targetScore === b.targetScore &&
    sameRally(a.variant, b.variant)
  );
}

function sameRallyStats(a: PongState, b: PongState): boolean {
  return (
    a.stats?.rally === b.stats?.rally &&
    a.stats?.best === b.stats?.best &&
    a.variant?.arcade === b.variant?.arcade
  );
}

function sameRally(a: PongVariant, b: PongVariant): boolean {
  return (
    a.scoring === b.scoring &&
    a.spin === b.spin &&
    a.superSpin === b.superSpin &&
    a.arena === b.arena &&
    a.pace === b.pace &&
    a.paddle === b.paddle &&
    a.rally === b.rally &&
    a.best === b.best &&
    Math.sign(a.curve) === Math.sign(b.curve)
  );
}

function arenaName(arena: PongArena | undefined): string | null {
  switch (arena) {
    case 'bumpers':
      return t`Pinball`;
    case 'portals':
      return t`Portals`;
    case 'barriers':
      return t`Moving walls`;
    case 'vortex':
      return t`Spin arena`;
    default:
      return null;
  }
}

function scoringName(scoring: PongVariant['scoring']): string | null {
  switch (scoring) {
    case 'deuce':
      return t`Win by two`;
    case 'rally':
      return t`Rally bonus`;
    case 'survival':
      return t`Endless rally`;
    default:
      return null;
  }
}

function paceName(pace: PongVariant['pace']): string | null {
  if (pace === 'turbo') return t`Turbo`;
  if (pace === 'chill') return t`Chill`;
  return null;
}

function spinName(mode: PongVariant): string | null {
  if (mode.superSpin) return t`Super spin`;
  return mode.spin ? t`Spin` : null;
}

function modeLabel(mode: PongVariant): string {
  const a = mode.arcade;
  if (a?.held) return t`Move to aim`;
  if (a?.active) {
    const side = a.beneficiary === 'left' ? t`Left` : t`Right`;
    return t`${side} · ${powerLabel(a.active)} · ${Math.ceil(a.remaining / 60)}s`;
  }
  if (a?.pickup) return t`Next · ${powerLabel(a.pickup.kind)}`;
  return courtLabel(mode);
}
function courtLabel(mode: PongVariant) {
  if (mode.curve > 0) return mode.superSpin ? t`Super spin ↓` : t`Spin ↓`;
  if (mode.curve < 0) return mode.superSpin ? t`Super spin ↑` : t`Spin ↑`;
  const parts = [
    arenaName(mode.arena),
    spinName(mode),
    scoringName(mode.scoring),
    paceName(mode.pace),
  ].filter((part): part is string => part !== null);
  if (parts.length > 0) return parts.join(' · ');
  if (mode.paddle === 'large') return t`Large paddles`;
  return mode.paddle === 'small' ? t`Pro paddles` : '';
}

export function useVariantDisplay(state: () => PongState) {
  const shown = createMemo(state, { equals: sameDisplay });
  const label = createMemo(() => {
    const mode = shown().variant;
    return mode ? modeLabel(mode) : '';
  });
  const detail = createMemo(() => stakes(shown()));
  return { label, detail };
}

export function nextPointWins(state: PongState): boolean {
  return (
    winsPointTarget(state, 'left', state.score.left + 1) ||
    winsPointTarget(state, 'right', state.score.right + 1)
  );
}

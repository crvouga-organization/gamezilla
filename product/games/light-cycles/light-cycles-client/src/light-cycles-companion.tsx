import { courseLayout } from '@product/light-cycles-shared/light-cycles-course';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';
import { t } from '@lingui/core/macro';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { decodeLightCycles } from './light-cycles-decode';

function arenaTip(state: LightCyclesState): string | null {
  const layout = courseLayout(state);
  if (layout?.storm)
    return t`The storm walls close inward. Claim space near the center before the outer rings seal.`;
  if (layout?.name === 'portals')
    return t`Ride onto warp portal A or B to jump across the arena. Check the exit lane before entering.`;
  if (layout?.name === 'speedway')
    return t`Follow boost strip arrows to surge ahead and cut rivals off before they turn.`;
  if (state.torus)
    return t`Every edge wraps straight to the opposite side. Watch for rivals arriving across the border.`;
  if (state.gates)
    return t`Marked gates lead across the arena. Check the other end before entering.`;
  if (state.trailLimit !== undefined)
    return t`Trails fade after ${state.trailLimit} cells. Follow a rival's dissolving tail to slip through tight walls.`;
  if (state.speed === 'hyper')
    return t`Hyper speed leaves little reaction time. Queue turns a step early before tight corners.`;
  if (state.circuit || layout?.name === 'labyrinth')
    return t`Scout a route around the barriers. Look for a second exit.`;
  return null;
}

function escapePlan(state: LightCyclesState): string {
  if (state.crashes.length)
    return t`Riders are out but their trails stay. Keep an exit open.`;
  if (state.powers)
    return t`Boost costs four energy. Brake costs three. Ride alongside a wall to recharge twice as fast. Pickups activate on contact.`;
  const special = arenaTip(state);
  if (special !== null) return special;
  if (state.seats.length > 2)
    return t`Watch all ${state.seats.length} trails. Leave a side lane open if the center gets crowded.`;
  if (state.round > 1 && state.round % 2 === 0)
    return t`Try a wider first turn. Save space to double back if your rival cuts across.`;
  return t`Leave room to turn twice. Even your own trail can close the way out.`;
}

export function lightCyclesCompanionTip(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  const state = decodeLightCycles(position);
  if (!state || state.phase === 'completed' || !state.seats.includes(viewer))
    return null;
  if (state.phase === 'round-over' && state.roundWinner === viewer)
    return {
      topic: 'cycleRound',
      mood: 'delighted',
      message: t`You took round ${state.round}. Look for space at the next start.`,
    };
  return crashTip(state, viewer);
}

function crashTip(
  state: LightCyclesState,
  viewer: GameSide
): GameCompanionTip | null {
  const crash = state.crashes.find((event) => event.seat === viewer);
  switch (crash?.cause) {
    case 'wall':
      return {
        topic: 'cycleTurn',
        mood: 'kind',
        message: t`You hit a wall. Try turning while you still have a square to spare.`,
      };
    case 'trail':
      return {
        topic: 'cycleTrail',
        mood: 'kind',
        message: t`A trail closed that lane. Check the far end before you turn in.`,
      };
    case 'contested':
      return {
        topic: 'cycleClash',
        mood: 'surprised',
        message: t`You reached the same square together. Try a wider approach.`,
      };
    case 'retired':
      return null;
    default:
      return {
        topic: 'cycleSpace',
        mood: 'calm',
        message: escapePlan(state),
        quiet: !(state.phase === 'countdown' && state.round === 1),
        opening: state.phase === 'countdown' && state.round === 1,
      };
  }
}

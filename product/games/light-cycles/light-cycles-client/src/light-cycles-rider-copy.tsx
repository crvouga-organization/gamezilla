import { t } from '@lingui/core/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { LIGHT_CYCLES_RIDERS } from '@product/light-cycles-shared/light-cycles-config';
import type { LightCyclesCrash } from '@product/light-cycles-shared/light-cycles-state';

export function riderName(seat: GameSide): string {
  return LIGHT_CYCLES_RIDERS[seat].name;
}

export function riderList(sides: readonly GameSide[]): string {
  const [first, second, ...rest] = sides.map(riderName);
  if (first === undefined || second === undefined) return first ?? '';
  if (rest.length > 0) return [first, second, ...rest].join(', ');
  return t`${first} and ${second}`;
}

export function ownCrashText(crash: LightCyclesCrash): string {
  switch (crash.cause) {
    case 'wall':
      return t`You hit a wall.`;
    case 'trail':
      return t`You hit a trail.`;
    case 'contested':
      return t`You tried to enter the same cell as another rider.`;
    case 'retired':
      return t`You retired.`;
  }
}

export function crashText(crash: LightCyclesCrash): string {
  const name = riderName(crash.seat);
  switch (crash.cause) {
    case 'wall':
      return t`${name} hit a wall.`;
    case 'trail':
      return t`${name} hit a trail.`;
    case 'contested':
      return t`${name} tried to enter the same cell as another rider.`;
    case 'retired':
      return t`${name} retired.`;
  }
}

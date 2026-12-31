import type { DinosaurParts, Features } from './catalog';
import type { Activity, Performance } from './performance';
import { encounterPose, temperaments } from './performance';

export function tune(look: DinosaurParts, key: keyof Features) {
  return look.features?.[key] ?? 0;
}

export function scaleAt(x: number, y: number, width: number, height = width) {
  return `translate(${x} ${y}) scale(${width} ${height}) translate(${-x} ${-y})`;
}

type Gesture = {
  left: number;
  right: number;
  tilt: number;
  lift: number;
  stride: number;
};
const poses: Record<Activity, Gesture> = {
  idle: { left: -16, right: -20, tilt: 0, lift: 0, stride: 0 },
  wave: { left: 114, right: -18, tilt: 4, lift: 0, stride: 0 },
  hello: { left: 115, right: 7, tilt: -5, lift: 0, stride: 9 },
  walk: { left: 24, right: -49, tilt: -4, lift: 1, stride: 18 },
  rest: { left: -45, right: -40, tilt: -13, lift: -5, stride: 0 },
  celebrate: { left: 121, right: 121, tilt: 2, lift: 12, stride: 0 },
  dance: { left: 62, right: 131, tilt: 9, lift: 3, stride: 15 },
  play: { left: 95, right: 61, tilt: -12, lift: 13, stride: -12 },
  pet: { left: -48, right: -46, tilt: 10, lift: 4, stride: 0 },
};

export function stillPose(look: DinosaurParts, cue: Performance) {
  const scene = encounterPose(look.personality, cue, 1.5);
  const action = scene?.action ?? cue.action;
  const gesture = poses[action];
  const facing = (cue.facing ?? 0) > 0 ? -1 : 1;
  const trait = temperaments[look.personality];
  const turn = scene?.nod ?? (action === 'idle' ? 0 : trait.tilt);
  const tilt = gesture.tilt + 22 * turn;
  const lift = gesture.lift * trait.energy;
  const zoom = cue.zoom ?? 1;
  const angle = action === 'dance' ? 7 : 0;
  return {
    ...gesture,
    tilt,
    action,
    transform: `translate(160 112) scale(${facing * zoom} ${zoom}) translate(-160 ${-112 - lift}) rotate(${angle} 152 250)`,
  };
}
export type Still = ReturnType<typeof stillPose>;

export function snoutTransform(look: DinosaurParts) {
  const length = tune(look, 'snoutLength');
  const y = tune(look, 'snoutHeight') * -1.9;
  const width = 1 + tune(look, 'snoutWidth') * 0.052;
  return `translate(${length * -3.1} ${y}) ${scaleAt(113, 201, width, 1 + length * 0.025)}`;
}

export function headTransform(look: DinosaurParts, pose: Still | undefined) {
  const long = look.species === 'brontosaurus';
  const size = 1 + tune(look, 'headSize') * 0.03;
  const scale = (long ? 0.86 : 1) * size;
  if (!pose) return scaleAt(150, long ? 97 : 159, scale);
  const y = (long ? 106 : 125) + (pose.action === 'rest' ? 15 : 0);
  return `translate(145 ${y}) rotate(${pose.tilt}) scale(${0.74 * scale}) translate(-150 -152)`;
}

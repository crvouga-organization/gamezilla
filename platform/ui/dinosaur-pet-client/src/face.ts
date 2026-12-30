import {
  dark,
  milk,
  mix,
  type Paint,
  type Point,
  peach,
  type Sculpture,
  sides,
} from './sculpture';

const iris: Record<Sculpture['look']['eyes'], Paint> = {
  umber: [0.36, 0.21, 0.14],
  jade: [0.04, 0.81, 0.54],
  violet: [0.59, 0.35, 0.92],
  ice: [0.24, 0.81, 1],
  hazel: [0.96, 0.63, 0.22],
  ruby: [0.97, 0.22, 0.14],
};
const pupil: Paint = [0.065, 0.046, 0.102];
function lid(s: Sculpture, [x, y, z]: Point) {
  const arc = s.look.expression === 'sleepy' ? -0.106 : 0.148;
  s.curve(
    [
      [x - 0.122, y, z + 0.052],
      [x, y + arc, z + 0.109],
      [x + 0.122, y, z + 0.052],
    ],
    0.029,
    0.029,
    dark
  );
}
function brow(s: Sculpture, k: number, [x, y, z]: Point, fierce: boolean) {
  const high = s.look.expression === 'curious' && k === 1;
  const color = mix(s.body, dark, 0.51);
  s.orb(
    [
      x,
      y + s.tune('browHeight') * 0.017 + (fierce ? 0.13 : high ? 0.297 : 0.221),
      z + (fierce ? 0.083 : -0.028),
    ],
    fierce ? [0.232, 0.069, 0.078] : [0.084, 0.026, 0.034],
    color,
    {
      spin: [
        0,
        k * 0.41,
        k *
          (s.tune('browAngle') * 0.083 + (fierce ? 0.39 : high ? 0.28 : -0.15)),
      ],
    }
  );
}
function intense(s: Sculpture) {
  return s.bold || (!s.soft && s.look.expression === 'fierce');
}
function eye(s: Sculpture, k: number, delighted: boolean) {
  const fierce = intense(s);
  const gap = s.tune('eyeGap') * 0.024;
  const x = k * (gap + (s.soft ? 0.477 : 0.451)),
    y = s.y + 0.073 + s.tune('eyeHeight') * 0.019,
    z = (s.soft ? 0.708 : s.bold ? 0.713 : 0.664) - gap * 0.539;
  if (
    delighted ||
    ['sleepy', 'excited'].includes(s.look.expression) ||
    (k < 0 && s.look.expression === 'wink')
  ) {
    lid(s, [x, y, z]);
    return;
  }
  brow(s, k, [x, y, z], fierce);
  pupilDetails(s, k, [x, y, z], fierce);
}
function pupilDetails(
  s: Sculpture,
  k: number,
  [x, y, z]: Point,
  fierce: boolean
) {
  const r =
    (s.soft ? 0.198 : fierce ? 0.134 : 0.159) * (1 + s.tune('eyeSize') * 0.063);
  const spin: Point = [
    -0.025,
    k * 0.406,
    k * (s.tune('eyeTilt') * 0.097 + (fierce ? 0.24 : 0)),
  ];
  const size = r * (fierce ? 0.91 : 1.104);
  s.joint = 2;
  s.orb([x, y, z], [r, size, 0.108], pupil, { spin, gloss: 0.88, detail: 32 });
  s.orb(
    [x + k * 0.023, y - 0.02, z + 0.031],
    [r * 0.885, size * 0.845, 0.096],
    iris[s.look.eyes],
    { spin, gloss: 0.64, detail: 28 }
  );
  s.orb(
    [x + k * 0.028, y + 0.008, z + 0.058],
    [r * 0.753, size * 0.764, 0.085],
    pupil,
    { spin, gloss: 0.99, detail: 28 }
  );
  const g = fierce ? 0.023 : r * 0.273;
  s.orb(
    [x + k * 0.038 - g * 0.7, y + g * 1.27, z + 0.134],
    [g, g, 0.02],
    milk,
    { gloss: 2 }
  );
  if (!fierce)
    s.orb(
      [x + k * 0.046 + g, y - 0.037, z + 0.141],
      [0.017, 0.017, 0.012],
      milk,
      { gloss: 2 }
    );
  s.joint = 1;
}
function snout(s: Sculpture, happy: boolean) {
  const y = s.y;
  const smile =
    happy ||
    s.look.expression === 'happy' ||
    s.look.expression === 'wink' ||
    s.look.expression === 'excited';
  const fierce = s.look.expression === 'fierce' || s.bold;
  const muzzle = mix(s.body, s.belly, s.soft ? 0.71 : 0.49);
  s.orb([0, y - 0.237, 0.576], [0.518, 0.29, 0.443], muzzle, {
    shape: s.bold ? 0.659 : 0.814,
    detail: 44,
  });
  for (const k of sides) {
    const x = k * 0.154;
    s.orb(
      [x, y - 0.132, 0.994],
      [0.046, 0.037, 0.02],
      mix(muzzle, dark, 0.68),
      { spin: [-0.3, k * 0.17, k * 0.32] }
    );
  }
  mouth(s, smile, fierce);
}
function mouth(s: Sculpture, smile: boolean, fierce: boolean) {
  const y = s.y;
  if (smile) {
    s.curve(
      [
        [-0.178, y - 0.286, 0.996],
        [0, y - 0.455, 1.051],
        [0.178, y - 0.286, 0.996],
      ],
      0.021,
      0.021,
      dark
    );
    s.curve(
      [
        [-0.169, y - 0.287, 0.999],
        [0, y - 0.324, 1.054],
        [0.169, y - 0.287, 0.999],
      ],
      0.019,
      0.019,
      dark
    );
    s.orb([0, y - 0.335, 1.018], [0.124, 0.04, 0.025], dark);
    s.orb([0, y - 0.362, 1.033], [0.075, 0.019, 0.013], peach);
  }
  if (!smile)
    s.curve(
      [
        [-0.255, y - 0.278, 0.974],
        [0, y - 0.355, 1.086],
        [0.255, y - (fierce ? 0.236 : 0.278), 0.974],
      ],
      0.018,
      0.018,
      dark
    );
  if (fierce || s.look.species === 'dragon')
    for (const k of sides) {
      s.curve(
        [
          [k * 0.181, y - 0.304, 1.005],
          [k * 0.193, y - 0.378, 1.012],
          [k * 0.18, y - 0.41, 1.005],
        ],
        0.046,
        0.006,
        milk
      );
    }
}
export function face(s: Sculpture) {
  const happy = s.happy;
  for (const k of sides) {
    eye(s, k, happy);
    if (s.soft || happy) {
      s.orb(
        [k * 0.607, s.y - 0.164, 0.602],
        [0.151, 0.075, 0.044],
        mix(peach, s.body, 0.221),
        { spin: [0.134, k * 0.654, 0.06] }
      );
    }
  }
  const offset = s.vertices.length;
  snout(s, happy);
  s.reshape(
    offset,
    [0, s.y - 0.24, 0.565],
    [1 + s.tune('snoutWidth') * 0.052, 1, 1 + s.tune('snoutLength') * 0.071],
    [0, s.tune('snoutHeight') * 0.015, 0]
  );
}

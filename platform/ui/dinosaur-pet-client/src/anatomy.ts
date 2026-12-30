import { milk, mix, type Sculpture, sides } from './sculpture';

function tail(s: Sculpture) {
  s.joint = 3;
  s.curve(
    [
      [0, 0.72, -0.16],
      [-0.11, 0.27, -1.45],
      [0.13, 1.05, -1.48],
    ],
    0.4,
    0.046,
    s.body
  );
  for (const i of [0, 1, 2]) {
    const r = (s.look.species === 'stegosaurus' ? 0.244 : 0.15) - i * 0.03;
    s.orb(
      [-0.02, 0.84 - i * 0.032, -0.84 - i * 0.225],
      [r * 0.52, r * 1.28, r],
      s.accent,
      { spin: [-0.57, 0, 0], shape: 0.76 }
    );
  }
  if (s.look.species === 'stegosaurus')
    for (const k of sides) {
      s.curve(
        [
          [0, 0.8, -1.37],
          [0.19 * k, 0.95, -1.48],
          [0.29 * k, 1.04, -1.54],
        ],
        0.09,
        0.006,
        s.belly
      );
    }
}
function foot(s: Sculpture, k: number) {
  s.joint = k < 0 ? 7 : 8;
  const x = k * 0.4;
  s.orb([x, 0.46, -0.03], [0.31, 0.38, 0.36], s.body);
  s.orb([x, 0.244, 0.17], [0.287, 0.242, 0.423], s.body, { shape: 0.8 });
  for (const t of [-1, 0, 1]) {
    const color = s.bold ? s.belly : mix(s.body, milk, 0.38);
    s.orb(
      [x + t * 0.141, 0.153, 0.512 - Math.abs(t) * 0.046],
      [0.079, 0.078, 0.105],
      color,
      { spin: [0, t * 0.19, 0] }
    );
  }
}
function paw(s: Sculpture, k: number) {
  s.joint = k < 0 ? 4 : 9;
  s.orb([k * 0.472, 0.964, 0.105], [0.156, 0.16, 0.155], s.body);
  s.orb([k * 0.539, 0.827, 0.254], [0.154, 0.303, 0.173], s.body, {
    spin: [-0.69, 0, k * 0.074],
  });
  for (const f of [-1, 0, 1]) {
    s.orb(
      [k * (0.518 + f * 0.064), 0.637 + f * 0.021, 0.437],
      [0.047, 0.056, 0.052],
      mix(s.body, milk, 0.14)
    );
  }
  s.joint = 0;
}
function torso(s: Sculpture) {
  const start = s.vertices.length;
  tail(s);
  s.reshape(
    start,
    [0, 0.66, -0.2],
    [1, 1, 1 + s.tune('tailLength') * 0.042],
    [0, 0, 0]
  );
  s.joint = 0;
  const tall = s.look.species === 'brontosaurus';
  const wide = (s.bold ? 0.71 : 0.617) + s.tune('build') * 0.023;
  s.orb([0, 0.716, 0], [wide, 0.671, 0.563], s.body);
  s.orb([0, 0.695, 0.25], [wide * 0.752, 0.531, 0.346], s.belly);
  if (tall) s.orb([0, 1.312, 0], [0.337, 0.638, 0.334], s.body);
  for (const k of sides) {
    foot(s, k);
    paw(s, k);
  }
  for (const i of [0, 1, 2]) {
    const r = 0.168 - i * 0.026;
    s.orb([0, 1.345 - i * 0.221, -0.354 - i * 0.105], [0.113, r, r], s.accent, {
      shape: 0.74,
    });
  }
}
function frill(s: Sculpture) {
  const fill = mix(s.accent, s.body, 0.16);
  s.orb([0, s.y + 0.087, -0.34], [1.041, 0.995, 0.235], fill);
  for (let i = -4; i <= 4; i++) {
    const a = i * 0.437,
      x = Math.sin(a),
      y = Math.cos(a);
    s.orb(
      [x * 0.92, s.y + 0.1 + y * 0.874, -0.255],
      [0.254, 0.239, 0.19],
      fill
    );
    s.orb(
      [x * 0.969, s.y + 0.1 + y * 0.922, -0.097],
      [0.108, 0.11, 0.067],
      mix(fill, milk, 0.51)
    );
  }
  for (const k of sides)
    s.curve(
      [
        [k * 0.498, s.y + 0.474, 0.399],
        [k * 0.612, s.y + 0.694, 0.529],
        [k * 0.69, s.y + s.tune('hornSize') * 0.04 + 0.944, 0.528],
      ],
      0.166,
      0.013,
      s.belly
    );
  s.curve(
    [
      [0, s.y - 0.096, 0.931],
      [0, s.y + 0.004, 1.028],
      [0, s.y + 0.16, 1.065],
    ],
    0.087,
    0.01,
    s.belly
  );
}
function crests(s: Sculpture) {
  const y = s.y;
  if (s.look.species === 'triceratops') {
    frill(s);
    return;
  }
  const plated = s.look.species === 'stegosaurus';
  for (let i = 0; i < 5; i++) {
    const a = 0.13 + i * 0.472;
    const r = (plated ? 0.277 : 0.157) * (1 - i * 0.058);
    s.orb(
      [0, y + 0.711 * Math.cos(a), -0.746 * Math.sin(a)],
      [r * 0.63, r * 1.25, r * 1.31],
      s.accent,
      { spin: [-a - 0.13, 0, 0], shape: plated ? 0.59 : 0.86 }
    );
  }
  if (plated)
    for (const k of sides) {
      s.orb([k * 0.486, y + 0.648, -0.23], [0.108, 0.294, 0.172], s.accent, {
        shape: 0.54,
        spin: [-0.425, 0, -k * 0.66],
      });
      s.orb([k * 0.737, y + 0.337, -0.414], [0.116, 0.284, 0.176], s.accent, {
        shape: 0.54,
        spin: [-0.52, 0, -k * 1.017],
      });
    }
  for (const k of sides) headSpikes(s, k);
}
function headSpikes(s: Sculpture, k: number) {
  const y = s.y;
  const raptor = s.look.species === 'raptor';
  const dragon = s.look.species === 'dragon';
  if (raptor || dragon || s.look.hat === 'horns') {
    const x = (dragon ? 0.83 : 0.69) + s.tune('hornSize') * 0.032;
    s.curve(
      [
        [k * 0.538, y + 0.42, 0.001],
        [k * 0.697, y + 0.603, -0.072],
        [
          k * x,
          y + s.tune('hornSize') * 0.041 + (raptor ? 0.676 : 1.003),
          raptor ? -0.694 : -0.304,
        ],
      ],
      0.18,
      0.01,
      raptor ? s.accent : s.belly
    );
  }
  if (dragon || raptor) fins(s, k);
}
function fins(s: Sculpture, k: number) {
  const y = s.y;
  const dragon = s.look.species === 'dragon';
  const raptor = s.look.species === 'raptor';
  for (const i of [0, 1, 2]) {
    const z = raptor ? -0.77 : -0.39;
    s.curve(
      [
        [k * 0.704, y + 0.28 - 0.18 * i, -0.039],
        [k * 0.927, y + 0.37 - 0.21 * i, -0.24],
        [k * (dragon ? 1.138 : 1.012), y + 0.453 - 0.248 * i, z],
      ],
      0.129,
      0.01,
      s.accent
    );
  }
}
function wing(s: Sculpture, k: number) {
  s.joint = k < 0 ? 10 : 11;
  s.orb([k * 0.7, 1.03, -0.495], [0.443, 0.184, 0.117], s.accent, {
    spin: [0.05, k * 0.39, k * 0.68],
  });
  for (const i of [0, 1])
    s.orb(
      [k * (0.867 - 0.061 * i), 1.096 - i * 0.147, -0.699],
      [0.358, 0.084, 0.057],
      mix(s.accent, s.body, 0.171),
      { spin: [0, k * 0.339, k * (0.704 - 0.384 * i)] }
    );
  for (let i = 0; i < 3; i++)
    s.curve(
      [
        [k * 0.502, 0.9, -0.391],
        [k * 0.828, 1.229, -0.601],
        [k * (1.203 - 0.101 * i), 1.49 - i * 0.263, -0.883],
      ],
      0.093,
      0.019,
      i === 0 ? s.body : s.accent
    );
}
export function anatomy(s: Sculpture) {
  torso(s);
  if (s.look.species === 'dragon') for (const k of sides) wing(s, k);
  s.joint = 1;
  const start = s.vertices.length;
  crests(s);
  const ridge = 1 + s.tune('crestSize') * 0.038;
  s.reshape(start, [0, s.y, 0], [ridge, ridge, ridge], [0, 0, 0]);
  const scale = s.soft ? 1.057 : 1;
  s.orb([0, s.y, 0], [0.877 * scale, 0.742 * scale, 0.764 * scale], s.body, {
    shape: s.soft ? 0.93 : s.bold ? 0.71 : 0.855,
    detail: 48,
  });
}

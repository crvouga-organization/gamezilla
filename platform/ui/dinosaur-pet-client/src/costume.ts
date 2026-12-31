import {
  dark,
  gold,
  milk,
  mix,
  type Paint,
  type Point,
  peach,
  pigment,
  type Sculpture,
  sides,
} from './sculpture';

function bloom(s: Sculpture, [x, y, z]: Point) {
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 0.4;
    s.orb(
      [x + 0.143 * Math.sin(a), y + 0.143 * Math.cos(a), z],
      [0.105, 0.128, 0.065],
      mix(s.accent, milk, 0.32),
      { spin: [0, 0.22, -a] }
    );
  }
  s.orb([x, y, z + 0.036], [0.109, 0.109, 0.087], gold);
}
function headpiece(s: Sculpture, y: number) {
  const color = s.accent;
  if (s.look.hat === 'crown') {
    s.orb([0, y + 0.015, 0.094], [0.356, 0.142, 0.299], gold, { shape: 0.5 });
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const x = Math.sin(a) * 0.312,
        z = Math.cos(a) * 0.28;
      s.curve(
        [
          [x * 0.81, y + 0.09, z * 0.81 + 0.09],
          [x, y + 0.192, z + 0.09],
          [x * 1.08, y + 0.308, z * 1.08 + 0.09],
        ],
        0.146,
        0.025,
        gold
      );
      s.orb(
        [x * 1.08, y + 0.308, z * 1.08 + 0.09],
        [0.044, 0.044, 0.044],
        s.belly
      );
    }
    s.orb([0, y + 0.067, 0.383], [0.094, 0.107, 0.049], color, { gloss: 0.7 });
  }
  if (s.look.hat === 'party') {
    s.curve(
      [
        [0, y - 0.023, 0.13],
        [0, y + 0.182, 0.13],
        [-0.082, y + 0.56, 0.08],
      ],
      0.306,
      0.013,
      color
    );
    s.orb([0, y + 0.125, 0.112], [0.24, 0.06, 0.241], gold);
    s.orb([-0.084, y + 0.557, 0.079], [0.086, 0.085, 0.086], milk);
  }
  botanical(s, y);
}
function botanical(s: Sculpture, y: number) {
  if (s.look.hat === 'sprout') {
    s.curve(
      [
        [0, y - 0.05, 0],
        [0.1, y + 0.227, 0],
        [0.015, y + 0.314, 0],
      ],
      0.036,
      0.018,
      pigment.forest
    );
    for (const k of sides)
      s.orb(
        [k * 0.162 + 0.039, y + 0.31, 0.005],
        [0.208, 0.093, 0.093],
        pigment.mint,
        { spin: [0, 0, k * 0.56] }
      );
  }
  if (s.look.hat === 'flower') bloom(s, [0.291, y - 0.12, 0.531]);
}
function cap(s: Sculpture, y: number) {
  const bean = s.look.hat === 'beanie';
  if (!bean && s.look.hat !== 'cap') return;
  s.orb([0, y - 0.289, 0], [0.857, 0.47, 0.718], s.accent);
  s.orb(
    [0, y + 0.159, 0],
    bean ? [0.186, 0.176, 0.183] : [0.085, 0.064, 0.075],
    bean ? s.belly : s.accent
  );
  if (bean) {
    s.orb([0, y - 0.273, 0], [0.891, 0.135, 0.77], mix(s.accent, milk, 0.18), {
      shape: 0.67,
    });
    s.orb([0.32, y - 0.264, 0.726], [0.11, 0.097, 0.024], s.belly, {
      spin: [0, 0.28, 0.02],
      shape: 0.4,
    });
  } else {
    s.orb([0, y - 0.29, 0.622], [0.733, 0.069, 0.457], s.accent, {
      spin: [0.061, 0, 0],
    });
    s.orb([0, y - 0.13, 0.699], [0.118, 0.114, 0.032], s.belly);
  }
}
function collar(s: Sculpture) {
  const neck = s.look.neck;
  if (neck === 'none') return;
  const y = s.y - 0.736;
  const cloth = s.accent;
  s.joint = 0;
  s.orb([0, y - 0.006, 0], [0.659, 0.164, 0.613], cloth);
  if (neck === 'scarf' || neck === 'bandana') {
    const scarf = neck === 'scarf';
    s.orb(
      [scarf ? 0.332 : 0, y - 0.134, 0.52],
      scarf ? [0.146, 0.308, 0.084] : [0.24, 0.235, 0.103],
      cloth,
      { spin: [0, 0, scarf ? 0.31 : 0.79], shape: 0.57 }
    );
    s.orb(
      [scarf ? 0.316 : 0, y - 0.048, 0.596],
      [0.127, 0.113, 0.088],
      mix(cloth, milk, 0.127)
    );
  }
  jewelry(s, y);
}
function jewelry(s: Sculpture, y: number) {
  const neck = s.look.neck,
    cloth = s.accent;
  const steel: Paint = [0.38, 0.404, 0.49];
  if (neck === 'bow') {
    for (const k of sides)
      s.orb([k * 0.177, y - 0.064, 0.625], [0.169, 0.134, 0.08], cloth, {
        spin: [0, 0.126 * k, 0],
        shape: 0.674,
      });
    s.orb([0, y - 0.062, 0.685], [0.107, 0.103, 0.095], mix(cloth, milk, 0.18));
  }
  if (neck === 'bell') {
    s.orb([0, y - 0.166, 0.637], [0.161, 0.168, 0.153], gold, { gloss: 0.701 });
    s.orb([0, y - 0.198, 0.79], [0.037, 0.034, 0.013], dark);
  }
  if (neck === 'armor') {
    for (const k of sides) {
      s.orb([0.59 * k, y - 0.083, 0.106], [0.273, 0.136, 0.346], steel, {
        spin: [0, 0, -k * 0.37],
        shape: 0.523,
      });
      s.orb(
        [0.61 * k, y - 0.054, 0.183],
        [0.218, 0.123, 0.3],
        mix(steel, milk, 0.24),
        { spin: [0, 0, -k * 0.37], shape: 0.627 }
      );
    }
    s.orb([0, y - 0.115, 0.594], [0.232, 0.219, 0.097], steel, {
      shape: 0.49,
      spin: [0, 0, 0.785],
    });
    s.orb([0, y - 0.119, 0.66], [0.142, 0.143, 0.057], cloth, {
      shape: 0.45,
      spin: [0, 0, 0.785],
    });
  }
}
function heart(s: Sculpture, [x, y, z]: Point, r: number, color: Paint) {
  for (const k of sides)
    s.orb([x + r * 0.288 * k, y, z], [r * 0.51, r * 0.833, r * 0.269], color, {
      spin: [0, 0, -k * 0.636],
    });
}
function star(s: Sculpture, [x, y, z]: Point, r: number, color: Paint) {
  s.orb([x, y, z], [r * 0.743, r * 0.721, r * 0.52], color);
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 0.4,
      dx = r * Math.sin(a),
      dy = r * Math.cos(a);
    s.curve(
      [
        [x + dx * 0.453, y + dy * 0.453, z],
        [x + dx * 0.8, y + dy * 0.8, z],
        [x + dx, y + dy, z],
      ],
      r * 0.381,
      r * 0.073,
      color
    );
  }
}
function marks(s: Sculpture) {
  const m = s.look.markings;
  const y = s.y;
  const z = s.soft ? 0.704 : s.bold ? 0.722 : 0.665;
  const color = s.accent;
  if (m === 'stars') star(s, [0, y + 0.381, z + 0.027], 0.126, color);
  if (m === 'heartPatch') heart(s, [0, y + 0.364, z + 0.03], 0.135, color);
  stripes(s, y, z);
}
function stripes(s: Sculpture, y: number, z: number) {
  const m = s.look.markings,
    color = s.accent;
  if (m === 'scars') {
    for (const i of [0, 1]) {
      const x = 0.342 + i * 0.114;
      s.orb(
        [x, y + 0.347 - i * 0.008, z - 0.018 - i * 0.033],
        [0.027, 0.147, 0.05],
        color,
        { spin: [-0.376, 0.308, -0.456] }
      );
    }
  }
  for (const k of sides) {
    if (m === 'dots')
      for (const i of [0, 1, 2]) {
        s.orb(
          [k * (0.073 + 0.118 * i), y + 0.383 - 0.032 * i, z - 0.006],
          [0.061 - i * 0.009, 0.064 - i * 0.009, 0.045],
          color,
          { spin: [-0.31, 0.193 * k, 0] }
        );
      }
    if (m === 'stripes' && k === 1)
      for (const i of [0, 1, 2]) {
        s.orb(
          [(i - 1) * 0.177, y + 0.512, z - 0.176],
          [0.061, 0.18, 0.099],
          color,
          { spin: [-0.689, 0, (i - 1) * -0.22] }
        );
      }
  }
}
function charm(s: Sculpture) {
  const toy = s.look.toy;
  if (toy === 'none') return;
  s.joint = 9;
  const x = 0.689,
    y = 0.724,
    z = 0.577;
  if (toy === 'star') star(s, [x, y, z], 0.219, gold);
  if (toy === 'heart') heart(s, [x, y, z], 0.203, pigment.berry);
  if (toy === 'die') {
    s.orb([x, y, z], [0.146, 0.146, 0.146], milk, { shape: 0.32 });
    for (const i of [-1, 0, 1])
      s.orb(
        [x + i * 0.071, y + i * 0.071, z + 0.146],
        [0.029, 0.029, 0.012],
        dark
      );
  }
  if (toy === 'balloon') {
    s.curve(
      [
        [x, y, z],
        [1.482, 1.06, 0.369],
        [1.227, 1.782, 0.187],
      ],
      0.012,
      0.012,
      milk
    );
    s.orb([1.227, 2.134, 0.187], [0.307, 0.372, 0.306], pigment.berry, {
      gloss: 0.628,
    });
  }
  if (toy === 'leaf') {
    s.orb([x, y, z], [0.124, 0.229, 0.058], pigment.mint, {
      spin: [0, 0, -0.6],
    });
    s.curve(
      [
        [x - 0.13, y - 0.192, z + 0.061],
        [x, y, z + 0.067],
        [x + 0.096, y + 0.147, z + 0.062],
      ],
      0.012,
      0.012,
      pigment.forest
    );
  }
}
export function costume(s: Sculpture) {
  const happy = s.happy;
  s.joint = 1;
  marks(s);
  const y = s.y + (s.soft ? 0.767 : 0.716);
  headpiece(s, y);
  cap(s, y);
  collar(s);
  charm(s);
  if (happy) {
    s.joint = 5;
    heart(s, [-1.057, s.y + 0.686, 0.489], 0.156, pigment.berry);
    heart(s, [1.057, s.y + 0.564, 0.437], 0.108, peach);
  }
}

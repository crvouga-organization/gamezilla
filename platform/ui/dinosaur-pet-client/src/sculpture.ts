import type { DinosaurParts, Features } from './catalog';
export type Point = readonly [number, number, number];
export type Paint = Point;
export const milk: Paint = [1, 0.97, 0.88];
export const dark: Paint = [0.094, 0.067, 0.122];
export const peach: Paint = [1, 0.42, 0.43];
export const gold: Paint = [1, 0.73, 0.18];
export const pigment: Record<DinosaurParts['body'], Paint> = {
  stone: [0.56, 0.62, 0.67],
  pearl: [0.97, 0.94, 0.9],
  ink: [0.17, 0.19, 0.25],
  ocean: [0.095, 0.44, 0.64],
  mint: [0.31, 0.82, 0.62],
  sky: [0.42, 0.76, 0.98],
  berry: [0.95, 0.31, 0.51],
  peach: [1, 0.66, 0.5],
  lilac: [0.69, 0.55, 0.94],
  honey: gold,
  forest: [0.14, 0.53, 0.39],
  ember: [0.96, 0.27, 0.15],
};
export const sides = [-1, 1] as const;
export function mix(a: Paint, b: Paint, f: number): Paint {
  return [
    a[0] + (b[0] - a[0]) * f,
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
  ];
}
function unit([x, y, z]: Point): Point {
  const factor = Math.hypot(x, y, z) ** -1;
  return [x * factor, y * factor, z * factor];
}
function product(a: Point, b: Point): Point {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function rotate([ax, ay, az]: Point) {
  const a = Math.cos(ax),
    b = Math.sin(ax),
    c = Math.cos(ay),
    d = Math.sin(ay),
    e = Math.cos(az),
    f = Math.sin(az);
  return ([x, y, z]: Point): Point => {
    const v = a * y - b * z,
      w = b * y + a * z,
      u = c * x + d * w;
    return [e * u - f * v, f * u + e * v, c * w - d * x];
  };
}
type Surface = (u: number, v: number) => readonly [Point, Point];
export type Finish = {
  spin?: Point;
  gloss?: number;
  shape?: number;
  detail?: number;
};
const zero: Point = [0, 0, 0];
const power = (x: number, p: number) => Math.sign(x) * Math.abs(x) ** p;
function rounded(center: Point, size: Point, finish: Finish): Surface {
  const turn = rotate(finish.spin ?? zero);
  const p = finish.shape ?? 1;
  return (u, v) => {
    const angle = (v - 0.5) * Math.PI,
      r = Math.cos(angle);
    const x = Math.sin(u) * r,
      y = Math.sin(angle),
      z = Math.cos(u) * r;
    const [a, b, c] = turn([
      size[0] * power(x, p),
      size[1] * power(y, p),
      size[2] * power(z, p),
    ]);
    const n = turn(
      unit([
        power(x, 2 - p) * size[0] ** -1,
        power(y, 2 - p) * size[1] ** -1,
        power(z, 2 - p) * size[2] ** -1,
      ])
    );
    return [[center[0] + a, center[1] + b, center[2] + c], n];
  };
}
function sweep(
  [a, b, c]: readonly [Point, Point, Point],
  start: number,
  end: number
): Surface {
  const axis = unit([c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
  const ref: Point = Math.abs(axis[2]) > 0.85 ? [0, 1, 0] : [0, 0, 1];
  return (u, t) => {
    const ab = mix(a, b, t),
      bc = mix(b, c, t),
      center = mix(ab, bc, t);
    const delta: Point = [bc[0] - ab[0], bc[1] - ab[1], bc[2] - ab[2]];
    const forward = unit(delta);
    const side = unit(product(forward, ref)),
      up = product(forward, side);
    const cos = Math.cos(u),
      sin = Math.sin(u);
    const x = cos * side[0] + sin * up[0],
      y = cos * side[1] + sin * up[1],
      z = cos * side[2] + sin * up[2];
    const radius = start + (end - start) * t;
    const slope = (start - end) * 0.5 * Math.hypot(...delta) ** -1;
    return [
      [center[0] + radius * x, center[1] + radius * y, center[2] + radius * z],
      unit([
        x + slope * forward[0],
        y + slope * forward[1],
        z + slope * forward[2],
      ]),
    ];
  };
}

const scenes: Record<DinosaurParts['backdrop'], readonly [Paint, Paint]> = {
  mist: [
    [0.985, 0.976, 0.974],
    [0.71, 0.746, 0.81],
  ],
  dawn: [
    [1, 0.866, 0.59],
    [1, 0.63, 0.702],
  ],
  dusk: [
    [1, 0.665, 0.638],
    [0.48, 0.358, 0.714],
  ],
  lagoon: [
    [0.722, 0.975, 0.819],
    [0.183, 0.692, 0.831],
  ],
  orchid: [
    [0.961, 0.797, 0.963],
    [0.575, 0.618, 0.972],
  ],
  lava: [
    [1, 0.66, 0.277],
    [0.702, 0.115, 0.221],
  ],
  night: [
    [0.219, 0.43, 0.81],
    [0.081, 0.084, 0.228],
  ],
};
function assertAppearance(look: DinosaurParts | undefined) {
  if (!look || !Object.hasOwn(scenes, look.backdrop))
    throw new TypeError('Invalid dinosaur appearance');
}
export class Sculpture {
  readonly vertices: number[] = [];
  readonly indices: number[] = [];
  readonly body: Paint;
  readonly accent: Paint;
  readonly belly: Paint;
  readonly soft: boolean;
  readonly bold: boolean;
  readonly y: number;
  joint = 0;
  constructor(
    readonly look: DinosaurParts,
    readonly happy = false
  ) {
    assertAppearance(look);
    const [floor, sky] = scenes[look.backdrop];
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        this.vertices.push(x, y, 0, ...floor, ...sky, -1, 6);
      }
    this.indices.push(0, 1, 2, 1, 2, 3);
    this.soft = look.style === 'soft';
    this.bold = look.style === 'bold';
    this.body = mix(pigment[look.body], milk, this.soft ? 0.2 : 0);
    this.accent = mix(pigment[look.accent], milk, this.soft ? 0.13 : 0);
    this.belly = mix(milk, this.body, 0.16);
    this.y = look.species === 'brontosaurus' ? 2.035 : 1.813;
  }
  tune(key: keyof Features) {
    return this.look.features?.[key] ?? 0;
  }
  reshape(offset: number, center: Point, scale: Point, shift: Point) {
    for (let i = offset; i < this.vertices.length; i += 11) {
      for (const axis of [0, 1, 2] as const) {
        const origin = center[axis];
        this.vertices[i + axis] =
          origin +
          ((this.vertices[i + axis] ?? origin) - origin) * scale[axis] +
          shift[axis];
      }
    }
  }
  private mesh(
    color: Paint,
    fn: Surface,
    [n, m]: readonly [number, number],
    gloss: number
  ) {
    const base = this.vertices.length / 11;
    for (let j = 0; j <= m; j++) {
      for (let i = 0; i <= n; i++) {
        const [point, normal] = fn(i * Math.PI * 2 * n ** -1, j * m ** -1);
        this.vertices.push(...point, ...normal, ...color, gloss, this.joint);
        if (i === n || j === m) continue;
        const k = base + j * (n + 1) + i;
        this.indices.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1);
      }
    }
  }
  orb(center: Point, size: Point, color: Paint, finish: Finish = {}) {
    const d = finish.detail ?? (Math.max(...size) > 0.46 ? 32 : 16);
    this.mesh(
      color,
      rounded(center, size, finish),
      [d, d * 0.5],
      finish.gloss ?? 0.12
    );
  }
  curve(
    [a, b, c]: readonly [Point, Point, Point],
    start: number,
    end: number,
    color: Paint
  ) {
    this.mesh(
      color,
      sweep([a, b, c], start, end),
      [start > 0.08 ? 16 : 8, 12],
      0.12
    );
    if (end > 0.005) this.orb(c, [end, end, end], color, { detail: 10 });
    if (start === end)
      this.orb(a, [start, start, start], color, { detail: 10 });
  }
}

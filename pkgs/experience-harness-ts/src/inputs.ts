import type { InputMark } from './input-contracts';

type Canvas = { width: number; height: number; offset: number };
type Point = { x: number; y: number };
type Sample = Point & {
  kind: InputMark['kind'];
  at: number;
  w: number;
  h: number;
};
const ms = (seconds: number) => Math.round(seconds * 1000);
const r = Math.round;

export function project(e: InputMark, canvas: Canvas): Sample {
  if (e.width <= 0 || e.height <= 0) {
    throw new RangeError('input mark viewport dimensions must be positive');
  }
  const scale = Math.min(canvas.width / e.width, canvas.height / e.height, 1);
  return {
    kind: e.kind,
    x: r(e.x * scale),
    y: r(e.y * scale),
    w: r(e.w * scale),
    h: r(e.h * scale),
    at: e.at + canvas.offset,
  };
}
function time(seconds: number) {
  const t = Math.max(0, r(seconds * 100));
  const pair = (n: number) => String(Math.floor(n) % 60).padStart(2, '0');
  return (
    `${Math.floor(t / 360000)}:` +
    pair(t / 6000) +
    ':' +
    pair(t / 100) +
    '.' +
    String(t % 100).padStart(2, '0')
  );
}
function header(c: Canvas) {
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${c.width}
PlayResY: ${c.height}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Pointer,Arial,20,&H0034CCFF,&H00000000,&H0021190F,&H80000000,0,0,0,0,100,100,0,0,1,2,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;
}
function draw(
  layer: number,
  range: [number, number],
  tags: string,
  shape: string
) {
  if (time(range[0]) === time(range[1])) return '';
  return `Dialogue: ${layer},${time(range[0])},${time(range[1])},Pointer,,0,0,0,,{\\p1${tags}}${shape}`;
}
const arrow = 'm 0 0 l 2 31 9 24 16 38 23 34 15 21 27 21';
const circle =
  'm 25 0 b 39 0 50 11 50 25 50 39 39 50 25 50 11 50 0 39 0 25 0 11 11 0 25 0';
const pos = (p: Point) => `${`\\pos(${p.x}` + ','}${p.y}` + ')';
function pulse(p: Sample, size: number) {
  const span: [number, number] = [p.at, p.at + 0.59];
  const start = r(size * 0.48);
  const tags =
    `${
      `${
        `${
          `${pos(p) + '\\an5\\fad(0,280)\\fscx'}${start}` + '\\fscy'
        }${start}` + '\\t(0,325,\\fscx'
      }${size}` + '\\fscy'
    }${size}` + ')';
  return [
    draw(1, span, tags + '\\1a&HFF&\\bord6\\3c&H201005&', circle),
    draw(2, span, tags + '\\1a&HDD&\\bord3.5\\3c&H34CCFF&', circle),
  ];
}
function target(p: Sample, size: number) {
  const span: [number, number] = [p.at, p.at + 0.78];
  const base = pos(p) + '\\an5\\fad(30,225)';
  if (p.kind === 'key')
    return [
      draw(
        3,
        span,
        base + '\\bord1.5',
        'm 0 0 l 36 0 36 23 0 23 m 3 4 l 3 9 8 9 8 4 m 15 4 l 15 9 20 9 20 4 m 27 4 l 27 9 32 9 32 4 m 6 14 l 6 19 30 19 30 14'
      ),
    ];
  const w = Math.max(16, p.w + 6),
    h = Math.max(16, p.h + 6);
  const frame = `m 0 0 l ${w} 0 ${w} ${h} 0 ${h}`;
  const tags = base + '\\1a&HFF&';
  return [
    draw(1, span, `${tags + '\\bord'}${r(size * 0.041)}`, frame),
    draw(
      2,
      span,
      `${tags + '\\bord'}${r(size * 0.022)}` + '\\3c&H34CCFF&',
      frame
    ),
  ];
}
function isDrag(p: Sample | undefined) {
  return p?.kind === 'drag' || p?.kind === 'release';
}
function motion(
  previous: Sample | undefined,
  p: Sample,
  next: Sample | undefined,
  size: number
) {
  const drag = isDrag(p);
  const gap = previous ? p.at - previous.at : 1;
  const travel = drag ? gap : Math.min(0.32, gap * 0.56);
  const start = p.at - travel;
  const until = next
    ? next.at - Math.min(0.32, (next.at - p.at) * 0.56)
    : Infinity;
  const end = isDrag(next) ? p.at : Math.min(until, p.at + 1.48);
  if (end - start < 0.005) return [];
  const from = previous ?? p;
  const glide = drag ? travel : travel * 0.7;
  const move = `\\move(${from.x},${from.y},${p.x},${p.y},0,${Math.max(1, ms(glide))})`;
  const tags =
    move +
    `\\fad(${gap > 1.8 ? 90 : 0},${end >= p.at + 1.47 ? 240 : 0})\\fscx${size}\\fscy${size}`;
  return [
    draw(4, [start, end], tags + '\\bord4\\3c&HFFFFFF&', arrow),
    draw(5, [start, end], tags + '\\bord2.2', arrow),
  ];
}
function pointerSamples(points: Sample[]) {
  return points.filter((p, i) => {
    if (p.kind === 'focus' || p.kind === 'key') return false;
    const next = points[i + 1];
    if (p.kind === 'move' && next?.kind === 'press' && next.at - p.at < 0.09)
      return false;
    if (p.kind === 'release' && points[i - 1]?.kind !== 'drag') return false;
    return true;
  });
}
export function annotations(marks: InputMark[], canvas: Canvas) {
  const points = marks.map((p) => project(p, canvas));
  const size = Math.max(88, Math.min(146, r(canvas.width / 12.8)));
  const lines = [header(canvas)];
  for (const [i, p] of points.entries()) {
    if (p.kind === 'press' || p.kind === 'tap' || p.kind === 'wheel')
      lines.push(...pulse(p, size));
    if (p.kind === 'focus' || p.kind === 'key') {
      const next = points[i + 1];
      if (next?.kind === p.kind && next.at - p.at < 0.035) continue;
      lines.push(...target(p, size));
    }
  }
  const pointers = pointerSamples(points);
  for (const [i, p] of pointers.entries())
    lines.push(...motion(pointers[i - 1], p, pointers[i + 1], size));
  return lines.filter(Boolean).join('\n') + '\n';
}

import type {
  PixelBox,
  RawRgbaFrame,
  RgbaColor,
  SurfaceSeparationSample,
  TextContrastSample,
  Violation,
} from './types';

type Rgb = readonly [number, number, number];

const WCAG_NORMAL_MIN = 4.5;
const WCAG_LARGE_MIN = 3.0;
const APCA_NORMAL_MIN = 60;
const APCA_LARGE_MIN = 45;
const MODAL_EDGE_CONTRAST_MIN = 1.12;
const MODAL_EDGE_RGB_DIST_MIN = 10;
const MAX_CONTRAST_VIOLATIONS = 12;

function srgbToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: Rgb): number {
  return (
    0.2126 * srgbToLinear(rgb[0]) +
    0.7152 * srgbToLinear(rgb[1]) +
    0.0722 * srgbToLinear(rgb[2])
  );
}

export function wcagContrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function apcaY(rgb: Rgb): number {
  const y =
    0.2126729 * (rgb[0] / 255) ** 2.4 +
    0.7151522 * (rgb[1] / 255) ** 2.4 +
    0.072175 * (rgb[2] / 255) ** 2.4;
  return y > 0.022 ? y : y + (0.022 - y) ** Math.SQRT2;
}

export function apcaContrast(fg: Rgb, bg: Rgb): number {
  const yTxt = apcaY(fg);
  const yBg = apcaY(bg);
  if (Math.abs(yBg - yTxt) < 0.0005) return 0;
  if (yBg > yTxt) {
    const sapc = (yBg ** 0.56 - yTxt ** 0.57) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (yBg ** 0.65 - yTxt ** 0.62) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}

export function compositeOver(fg: RgbaColor, bg: Rgb): Rgb {
  const alpha = Math.max(0, Math.min(1, fg.a));
  const inv = 1 - alpha;
  return [
    Math.round(fg.r * alpha + bg[0] * inv),
    Math.round(fg.g * alpha + bg[1] * inv),
    Math.round(fg.b * alpha + bg[2] * inv),
  ];
}

function readPixel(frame: RawRgbaFrame, x: number, y: number): Rgb | null {
  if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) return null;
  const idx = (y * frame.width + x) * 4;
  const r = frame.data[idx];
  const g = frame.data[idx + 1];
  const b = frame.data[idx + 2];
  if (r === undefined || g === undefined || b === undefined) return null;
  return [r, g, b];
}

function rgbDistance(a: Rgb, b: Rgb): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function medianChannel(values: number[]): number {
  if (values.length === 0) return 0;
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 0;
}

function medianRgb(pixels: readonly Rgb[]): Rgb {
  return [
    medianChannel(pixels.map((p) => p[0])),
    medianChannel(pixels.map((p) => p[1])),
    medianChannel(pixels.map((p) => p[2])),
  ];
}

function isLargeText(fontSizePx: number, fontWeight: number): boolean {
  return fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
}

function clampCoord(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function sampleRingPixels(
  frame: RawRgbaFrame,
  rect: PixelBox,
  bgRect?: PixelBox
): Rgb[] {
  const pixels: Rgb[] = [];
  const bound = bgRect ?? {
    x: 0,
    y: 0,
    width: frame.width,
    height: frame.height,
  };
  const minX = Math.max(0, Math.floor(bound.x));
  const minY = Math.max(0, Math.floor(bound.y));
  const maxX = Math.min(frame.width - 1, Math.ceil(bound.x + bound.width) - 1);
  const maxY = Math.min(
    frame.height - 1,
    Math.ceil(bound.y + bound.height) - 1
  );
  const x0 = clampCoord(Math.floor(rect.x), minX, maxX);
  const y0 = clampCoord(Math.floor(rect.y), minY, maxY);
  const x1 = clampCoord(Math.ceil(rect.x + rect.width), minX, maxX);
  const y1 = clampCoord(Math.ceil(rect.y + rect.height), minY, maxY);
  const spanX = Math.max(0, x1 - x0);
  const stepX = Math.max(1, Math.floor(spanX / 10));
  const countX = Math.floor(spanX / stepX) + 1;
  const topY = clampCoord(y0 - 2, minY, maxY);
  const botY = clampCoord(y1 + 2, minY, maxY);
  for (let i = 0; i < countX; i++) {
    const x = x0 + i * stepX;
    const pTop = readPixel(frame, x, topY);
    const pBot = readPixel(frame, x, botY);
    if (pTop) pixels.push(pTop);
    if (pBot) pixels.push(pBot);
  }
  const midY = Math.round((y0 + y1) / 2);
  const pLeft = readPixel(frame, clampCoord(x0 - 2, minX, maxX), midY);
  const pRight = readPixel(frame, clampCoord(x1 + 2, minX, maxX), midY);
  if (pLeft) pixels.push(pLeft);
  if (pRight) pixels.push(pRight);
  return pixels;
}

function sampleBackgroundPixels(
  frame: RawRgbaFrame,
  rect: PixelBox,
  fgApprox: Rgb,
  bgRect?: PixelBox
): { readonly bg: Rgb; readonly highVariance: boolean } | null {
  const ring = sampleRingPixels(frame, rect, bgRect);
  if (ring.length === 0) return null;
  const filtered = ring.filter((p) => rgbDistance(p, fgApprox) > 12);
  const pool = filtered.length >= 4 ? filtered : ring;
  const bg = medianRgb(pool);
  let farCount = 0;
  for (const p of pool) {
    if (rgbDistance(p, bg) > 48) farCount += 1;
  }
  return { bg, highVariance: farCount > pool.length * 0.45 };
}

function peakInteriorFg(
  frame: RawRgbaFrame,
  rect: PixelBox,
  bg: Rgb
): Rgb | null {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(frame.width - 1, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(frame.height - 1, Math.ceil(rect.y + rect.height));
  if (x1 <= x0 || y1 <= y0) return null;
  const spanX = x1 - x0;
  const spanY = y1 - y0;
  const stepX = Math.max(1, Math.floor(spanX / 14));
  const stepY = Math.max(1, Math.floor(spanY / 8));
  const countX = Math.floor(spanX / stepX) + 1;
  const countY = Math.floor(spanY / stepY) + 1;
  let best: Rgb | null = null;
  let bestDist = -1;
  for (let iy = 0; iy < countY; iy++) {
    const y = y0 + iy * stepY;
    for (let ix = 0; ix < countX; ix++) {
      const p = readPixel(frame, x0 + ix * stepX, y);
      if (!p) continue;
      const dist = rgbDistance(p, bg);
      if (dist > bestDist) {
        bestDist = dist;
        best = p;
      }
    }
  }
  return best;
}

function effectiveContrastMetrics(
  frame: RawRgbaFrame,
  sample: TextContrastSample,
  bg: Rgb
): { readonly ratio: number; readonly apca: number } {
  const cssFg = compositeOver(sample.color, bg);
  const peakFg = peakInteriorFg(frame, sample.rect, bg);
  const cssRatio = wcagContrastRatio(cssFg, bg);
  const peakRatio = peakFg ? wcagContrastRatio(peakFg, bg) : 0;
  const effectiveFg = peakFg && peakRatio > cssRatio ? peakFg : cssFg;
  return {
    ratio: Math.max(cssRatio, peakRatio),
    apca: Math.abs(apcaContrast(effectiveFg, bg)),
  };
}

function isEvaluableTextSample(sample: TextContrastSample): boolean {
  return (
    !sample.isDisabled &&
    sample.color.a > 0.05 &&
    sample.rect.width >= 4 &&
    sample.rect.height >= 6
  );
}

function checkTextSample(
  frame: RawRgbaFrame,
  sample: TextContrastSample
): Violation | null {
  if (!isEvaluableTextSample(sample)) return null;
  const bgSample = sampleBackgroundPixels(
    frame,
    sample.rect,
    [sample.color.r, sample.color.g, sample.color.b],
    sample.bgRect
  );
  if (!bgSample || bgSample.highVariance) return null;
  const { ratio, apca } = effectiveContrastMetrics(frame, sample, bgSample.bg);
  const large = isLargeText(sample.fontSizePx, sample.fontWeight);
  const minRatio = large ? WCAG_LARGE_MIN : WCAG_NORMAL_MIN;
  const minApca = large ? APCA_LARGE_MIN : APCA_NORMAL_MIN;
  if (ratio >= minRatio || apca >= minApca) return null;
  return {
    category: 'contrast',
    rule: 'low-text-contrast',
    target: sample.target,
    detail: `rendered contrast ${ratio.toFixed(2)}:1 (APCA Lc ${apca.toFixed(0)}) below ${minRatio.toFixed(1)}:1 / Lc ${String(minApca)} for "${sample.text.slice(0, 32)}"`,
    rect: sample.rect,
  };
}

export function evaluateRenderedContrast(
  frame: RawRgbaFrame,
  samples: readonly TextContrastSample[]
): Violation[] {
  const violations: Violation[] = [];
  for (const sample of samples) {
    const violation = checkTextSample(frame, sample);
    if (!violation) continue;
    violations.push(violation);
    if (violations.length >= MAX_CONTRAST_VIOLATIONS) break;
  }
  return violations;
}

function edgeSeparation(
  frame: RawRgbaFrame,
  innerPoints: readonly (readonly [number, number])[],
  outerPoints: readonly (readonly [number, number])[]
): { readonly ratio: number; readonly dist: number } | null {
  const inner = innerPoints
    .map(([x, y]) => readPixel(frame, x, y))
    .filter((p): p is Rgb => p !== null);
  const outer = outerPoints
    .map(([x, y]) => readPixel(frame, x, y))
    .filter((p): p is Rgb => p !== null);
  if (inner.length === 0 || outer.length === 0) return null;
  const inRgb = medianRgb(inner);
  const outRgb = medianRgb(outer);
  return {
    ratio: wcagContrastRatio(inRgb, outRgb),
    dist: rgbDistance(inRgb, outRgb),
  };
}

function modalEdgeMetrics(
  frame: RawRgbaFrame,
  rect: PixelBox
): { readonly maxRatio: number; readonly maxDist: number } | null {
  const x0 = Math.round(rect.x);
  const y0 = Math.round(rect.y);
  const x1 = Math.round(rect.x + rect.width);
  const y1 = Math.round(rect.y + rect.height);
  const xs = [0.25, 0.5, 0.75].map((f) => Math.round(x0 + rect.width * f));
  const ys = [0.25, 0.5, 0.75].map((f) => Math.round(y0 + rect.height * f));
  const edges = [
    edgeSeparation(
      frame,
      xs.map((x) => [x, y0 + 3]),
      xs.map((x) => [x, y0 - 4])
    ),
    edgeSeparation(
      frame,
      xs.map((x) => [x, y1 - 3]),
      xs.map((x) => [x, y1 + 4])
    ),
    edgeSeparation(
      frame,
      ys.map((y) => [x0 + 3, y]),
      ys.map((y) => [x0 - 4, y])
    ),
    edgeSeparation(
      frame,
      ys.map((y) => [x1 - 3, y]),
      ys.map((y) => [x1 + 4, y])
    ),
  ].filter(
    (m): m is { readonly ratio: number; readonly dist: number } => m !== null
  );
  if (edges.length === 0) return null;
  return {
    maxRatio: Math.max(...edges.map((e) => e.ratio)),
    maxDist: Math.max(...edges.map((e) => e.dist)),
  };
}

export function evaluateSurfaceSeparation(
  frame: RawRgbaFrame,
  surfaces: readonly SurfaceSeparationSample[]
): Violation[] {
  const violations: Violation[] = [];
  for (const surface of surfaces) {
    if (surface.kind !== 'modal') continue;
    if (surface.rect.width < 80 || surface.rect.height < 60) continue;
    const coversViewport =
      surface.rect.width >= frame.width - 8 &&
      surface.rect.height >= frame.height - 8;
    if (coversViewport) continue;
    const metrics = modalEdgeMetrics(frame, surface.rect);
    if (!metrics) continue;
    if (
      metrics.maxRatio < MODAL_EDGE_CONTRAST_MIN &&
      metrics.maxDist < MODAL_EDGE_RGB_DIST_MIN
    ) {
      violations.push({
        category: 'contrast',
        rule: 'modal-surface-blends',
        target: surface.target,
        detail: `modal edge separation ${metrics.maxRatio.toFixed(2)}:1 (RGB dist ${metrics.maxDist.toFixed(1)}) blends into backdrop`,
        rect: surface.rect,
      });
    }
  }
  return violations;
}

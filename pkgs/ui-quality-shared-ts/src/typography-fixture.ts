import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  FixtureWarning,
  KeyValueRowSample,
  RawRgbaFrame,
  TypographySample,
  Violation,
} from './types';

export const EMPTY_CANVAS_INK_THRESHOLD = 0.05;
const INK_DIFF_TOLERANCE = 14;
const MAX_SHORT_BUTTON_CHARS = 28;
const RAGGED_KV_MAX_SHARE = 0.35;
const RAGGED_KV_MIN_LINES = 3;

function cornerBackgroundRgb(
  frame: RawRgbaFrame
): readonly [number, number, number] {
  const { width, height, data } = frame;
  const buckets = new Map<
    string,
    { r: number; g: number; b: number; count: number }
  >();
  const patch = Math.min(8, Math.floor(width / 4), Math.floor(height / 4));
  const corners = [
    [0, 0],
    [Math.max(0, width - patch), 0],
    [0, Math.max(0, height - patch)],
    [Math.max(0, width - patch), Math.max(0, height - patch)],
  ] as const;
  for (const [cx, cy] of corners) {
    for (let dy = 0; dy < patch; dy++) {
      for (let dx = 0; dx < patch; dx++) {
        const idx = ((cy + dy) * width + (cx + dx)) * 4;
        const r = data[idx] ?? 0;
        const g = data[idx + 1] ?? 0;
        const b = data[idx + 2] ?? 0;
        const key = `${String(r >> 2)},${String(g >> 2)},${String(b >> 2)}`;
        const prev = buckets.get(key) ?? { r, g, b, count: 0 };
        prev.count += 1;
        buckets.set(key, prev);
      }
    }
  }
  let best = { r: 0, g: 0, b: 0, count: -1 };
  for (const entry of buckets.values()) {
    if (entry.count > best.count) best = entry;
  }
  return [best.r, best.g, best.b];
}

function isInkPixel(
  data: Uint8Array,
  idx: number,
  bg: readonly [number, number, number]
): boolean {
  const dr = Math.abs((data[idx] ?? 0) - bg[0]);
  const dg = Math.abs((data[idx + 1] ?? 0) - bg[1]);
  const db = Math.abs((data[idx + 2] ?? 0) - bg[2]);
  return (
    dr > INK_DIFF_TOLERANCE ||
    dg > INK_DIFF_TOLERANCE ||
    db > INK_DIFF_TOLERANCE
  );
}

export function measureNonBgInkRatio(frame: RawRgbaFrame): number {
  if (frame.width <= 0 || frame.height <= 0) return 0;
  const bg = cornerBackgroundRgb(frame);
  const stride = frame.width * frame.height > 400_000 ? 2 : 1;
  assert.positiveInteger(stride, 'ink sampling stride must be positive');
  const rows = Math.ceil(frame.height / stride);
  const cols = Math.ceil(frame.width / stride);
  let total = 0;
  let ink = 0;
  for (let r = 0; r < rows; r++) {
    const rowOffset = r * stride * frame.width * 4;
    for (let c = 0; c < cols; c++) {
      if (isInkPixel(frame.data, rowOffset + c * stride * 4, bg)) ink += 1;
      total += 1;
    }
  }
  return total > 0 ? ink / total : 0;
}

function checkControlLabelWrap(sample: TypographySample): Violation | null {
  if (sample.rect.height <= sample.lineHeightPx * 1.55) return null;
  if (sample.inCommandBar && sample.lineCount <= 2) return null;
  if (sample.kind !== 'tab' && sample.text.length > MAX_SHORT_BUTTON_CHARS)
    return null;
  return {
    category: 'typography',
    rule: 'control-label-wrapped',
    target: sample.target,
    detail: `${sample.kind} label "${sample.text.slice(0, 32)}" wrapped onto ${String(sample.lineCount)} lines`,
    rect: sample.rect,
  };
}

function checkTypographySample(sample: TypographySample): Violation | null {
  if (sample.overflowing) {
    return {
      category: 'typography',
      rule: 'control-label-overflow',
      target: sample.target,
      detail: `${sample.kind} label "${sample.text.slice(0, 32)}" overflows its container bounds`,
      rect: sample.rect,
    };
  }
  if (sample.lineCount < 2 || sample.text.includes('\n')) return null;
  if (sample.kind === 'badge' || sample.kind === 'chip') {
    return {
      category: 'typography',
      rule: 'badge-wrapped',
      target: sample.target,
      detail: `${sample.kind} "${sample.text.slice(0, 32)}" wrapped onto ${String(sample.lineCount)} lines`,
      rect: sample.rect,
    };
  }
  return checkControlLabelWrap(sample);
}

export function evaluateTypographyViolations(
  samples: readonly TypographySample[],
  kvRows: readonly KeyValueRowSample[]
): Violation[] {
  const violations: Violation[] = [];
  for (const sample of samples) {
    const violation = checkTypographySample(sample);
    if (violation) violations.push(violation);
  }
  for (const row of kvRows) {
    if (row.rowWidth <= 0 || row.valueLineCount < RAGGED_KV_MIN_LINES) continue;
    const share = row.valueWidth / row.rowWidth;
    if (share >= RAGGED_KV_MAX_SHARE) continue;
    violations.push({
      category: 'typography',
      rule: 'ragged-key-value-wrap',
      target: row.target,
      detail: `value "${row.valueText.slice(0, 36)}" wraps onto ${String(row.valueLineCount)} lines in ${(share * 100).toFixed(0)}% of row width`,
      rect: row.rect,
    });
  }
  return violations;
}

function isScreenLikeStory(title: string, storyId: string): boolean {
  return (
    title.startsWith('Screens/') ||
    title.startsWith('Templates/') ||
    storyId.startsWith('screens-') ||
    storyId.startsWith('space-') ||
    storyId.startsWith('templates-') ||
    storyId.startsWith('layouts-')
  );
}

export function evaluateFixtureWarnings(options: {
  readonly title: string;
  readonly storyId: string;
  readonly nonBgInkRatio: number;
  readonly threshold?: number;
}): FixtureWarning[] {
  const threshold = options.threshold ?? EMPTY_CANVAS_INK_THRESHOLD;
  if (!isScreenLikeStory(options.title, options.storyId)) return [];
  if (options.nonBgInkRatio >= threshold) return [];
  return [
    {
      rule: 'empty-canvas-fixture',
      detail: `only ${(options.nonBgInkRatio * 100).toFixed(1)}% non-background ink (< ${(threshold * 100).toFixed(0)}% threshold) on ${options.title}; likely a bare/component-only fixture`,
      nonBgInkRatio: options.nonBgInkRatio,
    },
  ];
}

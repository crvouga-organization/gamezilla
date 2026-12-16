import type { ScreenBox } from './types';

export type AnnotationTool = 'arrow' | 'pen' | 'rect' | 'highlight' | 'blur';

export type AnnotationInk = 'red' | 'amber' | 'sky' | 'green';

export type NormalizedPoint = {
  readonly x: number;
  readonly y: number;
};

export type AnnotationStroke = {
  readonly tool: AnnotationTool;
  readonly ink: AnnotationInk;
  readonly points: readonly NormalizedPoint[];
};

export type CanvasSize = {
  readonly width: number;
  readonly height: number;
};

export type PixelRect = ScreenBox;

export const ANNOTATION_TOOLS: readonly {
  readonly id: AnnotationTool;
  readonly label: string;
}[] = [
  { id: 'arrow', label: 'Arrow' },
  { id: 'pen', label: 'Pen' },
  { id: 'rect', label: 'Box' },
  { id: 'highlight', label: 'Highlight' },
  { id: 'blur', label: 'Blur' },
];

export const ANNOTATION_INKS: readonly {
  readonly id: AnnotationInk;
  readonly label: string;
}[] = [
  { id: 'red', label: 'Red' },
  { id: 'amber', label: 'Amber' },
  { id: 'sky', label: 'Blue' },
  { id: 'green', label: 'Green' },
];

export const ANNOTATION_INK_TOKENS: Readonly<Record<AnnotationInk, string>> = {
  red: '--ui-color-destructive',
  amber: '--ui-color-amber',
  sky: '--ui-color-sky',
  green: '--ui-color-success',
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function normalizePointInBox(
  box: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  clientX: number,
  clientY: number
): NormalizedPoint {
  return {
    x: clamp01((clientX - box.left) / Math.max(1, box.width)),
    y: clamp01((clientY - box.top) / Math.max(1, box.height)),
  };
}

export function fitCanvasSize(
  width: number,
  height: number,
  maxEdge: number
): CanvasSize {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest === 0) {
    return { width: Math.max(1, width), height: Math.max(1, height) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function strokePixelRect(
  stroke: AnnotationStroke,
  size: CanvasSize
): PixelRect | null {
  const start = stroke.points[0];
  const end = stroke.points.at(-1);
  if (!start || !end) return null;
  const x1 = start.x * size.width;
  const y1 = start.y * size.height;
  const x2 = end.x * size.width;
  const y2 = end.y * size.height;
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

export function arrowEndpoints(
  stroke: AnnotationStroke,
  size: CanvasSize
): {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly leftX: number;
  readonly leftY: number;
  readonly rightX: number;
  readonly rightY: number;
} | null {
  const start = stroke.points[0];
  const end = stroke.points.at(-1);
  if (!start || !end) return null;
  const x1 = start.x * size.width;
  const y1 = start.y * size.height;
  const x2 = end.x * size.width;
  const y2 = end.y * size.height;
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length < 4) return null;
  const scale = Math.max(1, Math.min(size.width, size.height) / 420);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = Math.min(length * 0.45, 16 * scale);
  const spread = Math.PI / 6;
  return {
    x1,
    y1,
    x2,
    y2,
    leftX: x2 - head * Math.cos(angle - spread),
    leftY: y2 - head * Math.sin(angle - spread),
    rightX: x2 - head * Math.cos(angle + spread),
    rightY: y2 - head * Math.sin(angle + spread),
  };
}

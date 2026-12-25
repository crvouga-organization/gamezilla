import { assert } from '@platform/assert-shared/singleton';
import {
  PATH_ART,
  type PathTone,
} from '@product/game-ui-client/game-tile/path-art';
import type { LiveStrokeFrame } from './live-stroke';

type DrawingContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

const STITCH_DASHES: readonly (readonly number[])[] = PATH_ART.stitches.map(
  (pattern) =>
    pattern === 'none' ? [] : pattern.split(' ').map((part) => Number(part))
);
const GHOST_DASH = [2, 26];
const FULL_CIRCLE = Math.PI * 2;
const DIRTY_PAD = 40;

export type CanvasPalette = {
  readonly canvas: string;
  readonly text: string;
  readonly tones: ReadonlyMap<PathTone, string>;
};

export type DirtyRect = { x: number; y: number; w: number; h: number };
type Cell = { readonly x: number; readonly y: number };
type StrokeDraw = {
  readonly cells: readonly Cell[];
  readonly color: string;
  readonly connected: boolean;
  readonly stitch?: number;
};

const ALL_TONES: readonly PathTone[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
];

function resolveTone(
  root: HTMLElement,
  style: CSSStyleDeclaration,
  tone: PathTone
): string {
  const direct = style.getPropertyValue(`--ui-color-path-${tone}`).trim();
  if (direct && !direct.startsWith('var(')) return direct;
  const swatch = root.querySelector<HTMLElement>(`[data-tone="${tone}"]`);
  const probe = swatch?.querySelector<HTMLElement>('[data-shape]') ?? swatch;
  if (probe) {
    const computed = getComputedStyle(probe);
    if (computed.borderTopColor) return computed.borderTopColor;
    if (computed.stroke && computed.stroke !== 'none') return computed.stroke;
  }
  return direct || style.color;
}

export function readCanvasPalette(root: HTMLElement): CanvasPalette {
  const style = getComputedStyle(root);
  const tones = new Map<PathTone, string>();
  for (const tone of ALL_TONES) tones.set(tone, resolveTone(root, style, tone));
  return { canvas: style.backgroundColor, text: style.color, tones };
}

function isCollinear(cells: readonly Cell[], index: number): boolean {
  const prev = cells[index - 1];
  const cell = cells[index];
  const next = cells[index + 1];
  if (!prev || !cell || !next) return false;
  return (
    cell.x - prev.x === next.x - cell.x && cell.y - prev.y === next.y - cell.y
  );
}

function tracePolyline(ctx: DrawingContext, cells: readonly Cell[]): void {
  const first = cells[0];
  if (!first || cells.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(first.x * 100 + 50, first.y * 100 + 50);
  for (let i = 1; i < cells.length; i++) {
    const cell = cells[i];
    if (!cell || isCollinear(cells, i)) continue;
    ctx.lineTo(cell.x * 100 + 50, cell.y * 100 + 50);
  }
  ctx.stroke();
}

export function activeBounds(cells: readonly Cell[]): DirtyRect | null {
  const first = cells[0];
  if (!first) return null;
  let minX = first.x;
  let maxX = first.x;
  let minY = first.y;
  let maxY = first.y;
  for (const cell of cells) {
    if (cell.x < minX) minX = cell.x;
    if (cell.x > maxX) maxX = cell.x;
    if (cell.y < minY) minY = cell.y;
    if (cell.y > maxY) maxY = cell.y;
  }
  return {
    x: minX * 100 + 50 - DIRTY_PAD,
    y: minY * 100 + 50 - DIRTY_PAD,
    w: (maxX - minX) * 100 + DIRTY_PAD * 2,
    h: (maxY - minY) * 100 + DIRTY_PAD * 2,
  };
}

function drawTip(
  ctx: DrawingContext,
  cell: Cell,
  options: {
    readonly radius: number;
    readonly fill: string;
    readonly stroke: string;
    readonly strokeWidth: number;
  }
): void {
  ctx.beginPath();
  ctx.arc(cell.x * 100 + 50, cell.y * 100 + 50, options.radius, 0, FULL_CIRCLE);
  ctx.fillStyle = options.fill;
  ctx.fill();
  ctx.strokeStyle = options.stroke;
  ctx.lineWidth = options.strokeWidth;
  ctx.stroke();
}

function drawGhosts(
  ctx: DrawingContext,
  frame: LiveStrokeFrame,
  palette: CanvasPalette
): void {
  if (!frame.showSevered || frame.severed.length === 0) return;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 14;
  ctx.setLineDash(GHOST_DASH);
  for (const ghost of frame.severed) {
    if (ghost.cells.length < 2) continue;
    const style = frame.styles.get(ghost.pairId);
    if (!style) continue;
    ctx.strokeStyle = palette.tones.get(style.tone) ?? palette.text;
    tracePolyline(ctx, ghost.cells);
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}

function drawSavedPath(
  ctx: DrawingContext,
  stroke: StrokeDraw,
  palette: CanvasPalette
): void {
  if (stroke.cells.length >= 2) {
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = PATH_ART.width;
    tracePolyline(ctx, stroke.cells);
    const dash =
      stroke.stitch !== undefined ? STITCH_DASHES[stroke.stitch] : undefined;
    if (dash) {
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = palette.canvas;
      ctx.lineWidth = 6;
      ctx.setLineDash([...dash]);
      tracePolyline(ctx, stroke.cells);
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
    }
  }
  const last = stroke.cells.at(-1);
  if (!stroke.connected && last) {
    drawTip(ctx, last, {
      radius: 18,
      fill: palette.canvas,
      stroke: stroke.color,
      strokeWidth: 7,
    });
  }
}

export function drawActivePath(
  ctx: DrawingContext,
  stroke: StrokeDraw,
  palette: CanvasPalette
): void {
  if (stroke.cells.length >= 2) {
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = PATH_ART.width;
    tracePolyline(ctx, stroke.cells);
  }
  const last = stroke.cells.at(-1);
  if (!stroke.connected && last) {
    drawTip(ctx, last, {
      radius: 26,
      fill: stroke.color,
      stroke: palette.text,
      strokeWidth: 4,
    });
  }
}

export function drawBackground(
  ctx: DrawingContext,
  frame: LiveStrokeFrame,
  pal: CanvasPalette
) {
  drawGhosts(ctx, frame, pal);
  for (const path of frame.paths) {
    if (path.pairId === frame.pairId) continue;
    const style = frame.styles.get(path.pairId);
    if (!style) continue;
    drawSavedPath(
      ctx,
      {
        cells: path.cells,
        color: pal.tones.get(style.tone) ?? pal.text,
        stitch: style.stitch,
        connected: frame.connected.has(path.pairId),
      },
      pal
    );
  }
}

export type Background = {
  readonly width: number;
  readonly height: number;
  readonly columns: number;
  readonly rows: number;
  readonly frame: LiveStrokeFrame;
  readonly palette: CanvasPalette;
};

export type BackgroundPainter = {
  ask(input: Background): Promise<ImageBitmap>;
  pending(): number;
  stop(): void;
};

export function createPathBackgroundRenderer() {
  let canvas: OffscreenCanvas | undefined;
  return ({ width, height, columns, rows, frame, palette }: Background) => {
    if (!canvas || canvas.width !== width || canvas.height !== height)
      canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx || ctx.isContextLost())
      throw new Error('No offscreen drawing context');
    const gridWidth = columns * 100;
    const gridHeight = rows * 100;
    assert.positive(gridWidth, 'path grid width must be positive');
    assert.positive(gridHeight, 'path grid height must be positive');
    ctx.setTransform(width / gridWidth, 0, 0, height / gridHeight, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawBackground(ctx, frame, palette);
    return canvas.transferToImageBitmap();
  };
}

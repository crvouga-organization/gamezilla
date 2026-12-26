import {
  ANNOTATION_INK_TOKENS,
  type AnnotationInk,
  type AnnotationStroke,
  arrowEndpoints,
  type CanvasSize,
  fitCanvasSize,
  type NormalizedPoint,
  strokePixelRect,
} from '@product/feedback-shared/annotation';
import {
  DEFAULT_MAX_DIMENSION,
  type EvidenceMediaPort,
  type ImageNormalizationInput,
  type ImageNormalizationOptions,
  type ImageNormalizationPort,
  JPEG_QUALITIES,
} from '@product/feedback-shared/evidence';
import type {
  BugReportAnnotation,
  BugReportSubject,
  FeedbackCategory,
  ScreenBox,
  ScreenshotFile,
} from '@product/feedback-shared/types';
import { browserScreenshotPort, encodeCanvas } from './private-screenshot';
import { browserVideoCompressionPort } from './private-video';

type HostWindow = Window & typeof globalThis;

const DECODE_TIMEOUT_MS = 10_000;

type DecodedImage = {
  readonly width: number;
  readonly height: number;
  draw(context: CanvasRenderingContext2D, width: number, height: number): void;
  release(): void;
};

async function decodeWithBitmap(
  view: HostWindow,
  blob: Blob
): Promise<DecodedImage | null> {
  if (typeof view.createImageBitmap !== 'function') return null;
  try {
    const bitmap = await view.createImageBitmap(blob);
    if (bitmap.width <= 0 || bitmap.height <= 0) {
      bitmap.close();
      return null;
    }
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (context, width, height) =>
        context.drawImage(bitmap, 0, 0, width, height),
      release: () => bitmap.close(),
    };
  } catch {
    return null;
  }
}

function decodeWithImageElement(
  document: Document,
  view: HostWindow,
  blob: Blob,
  signal: AbortSignal | undefined
): Promise<DecodedImage | null> {
  if (typeof view.URL.createObjectURL !== 'function' || signal?.aborted)
    return Promise.resolve(null);
  const url = view.URL.createObjectURL(blob);
  const image = document.createElement('img');
  return new Promise((resolve) => {
    const listeners = new AbortController();
    let settled = false;
    const finish = (decoded: DecodedImage | null): void => {
      if (settled) return;
      settled = true;
      view.clearTimeout(timer);
      listeners.abort();
      if (decoded === null) view.URL.revokeObjectURL(url);
      resolve(decoded);
    };
    const timer = view.setTimeout(() => finish(null), DECODE_TIMEOUT_MS);
    const once = { once: true, signal: listeners.signal };
    image.addEventListener(
      'load',
      () => {
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;
        if (width <= 0 || height <= 0) return finish(null);
        finish({
          width,
          height,
          draw: (context, drawW, drawH) =>
            context.drawImage(image, 0, 0, drawW, drawH),
          release: () => view.URL.revokeObjectURL(url),
        });
      },
      once
    );
    image.addEventListener('error', () => finish(null), once);
    signal?.addEventListener('abort', () => finish(null), once);
    image.src = url;
  });
}

async function encodeJpegWithin(
  canvas: HTMLCanvasElement,
  maxBytes: number,
  signal: AbortSignal | undefined
): Promise<ScreenshotFile | null> {
  for (const quality of JPEG_QUALITIES) {
    if (signal?.aborted) return null;
    const file = await encodeCanvas(canvas, signal, quality, maxBytes);
    if (file) return file;
  }
  return null;
}

async function normalizeImageFile(
  document: Document,
  file: ImageNormalizationInput,
  options: ImageNormalizationOptions,
  media?: EvidenceMediaPort
): Promise<ScreenshotFile | null> {
  const view = document.defaultView;
  if (!view || options.signal?.aborted) return null;
  const blob = await file.blob();
  if (options.signal?.aborted) return null;
  const bg = view
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--ui-color-bg')
    .trim();
  const resized = await media?.jpeg(blob, bg, options);
  if (options.signal?.aborted) return null;
  if (resized) return resized;
  return normalizeLocally(view, blob, bg, options);
}

async function normalizeLocally(
  view: HostWindow,
  blob: Blob,
  bg: string,
  options: ImageNormalizationOptions
): Promise<ScreenshotFile | null> {
  const { document } = view;
  const decoded =
    (await decodeWithBitmap(view, blob)) ??
    (await decodeWithImageElement(document, view, blob, options.signal));
  if (!decoded) return null;
  try {
    if (options.signal?.aborted) return null;
    const size = fitCanvasSize(
      decoded.width,
      decoded.height,
      options.maxDimension ?? DEFAULT_MAX_DIMENSION
    );
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    if (bg) {
      context.fillStyle = bg;
      context.fillRect(0, 0, size.width, size.height);
    }
    decoded.draw(context, size.width, size.height);
    return await encodeJpegWithin(canvas, options.maxBytes, options.signal);
  } finally {
    decoded.release();
  }
}

function browserImageNormalizationPort(
  document: Document,
  media?: EvidenceMediaPort
): ImageNormalizationPort {
  return {
    normalize: (file, options) =>
      normalizeImageFile(document, file, options, media).catch(() => null),
  };
}

export function captureEvidence(document: Document, media?: EvidenceMediaPort) {
  return {
    screenshot: browserScreenshotPort(document, media),
    normalizeImage: browserImageNormalizationPort(document, media),
    compressVideo: browserVideoCompressionPort(document, media),
  };
}

export function savePicture(window: HostWindow, url: string): void {
  const link = window.document.createElement('a');
  link.href = url;
  link.download =
    new URL(url, window.location.href).pathname.split('/').pop() ?? '';
  link.click();
}

async function asPng(
  window: Window,
  source: Blob,
  media?: EvidenceMediaPort
): Promise<Blob> {
  const png = await media?.png(source);
  if (png) return png;
  const bitmap = await window.createImageBitmap(source);
  const canvas = window.document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  try {
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('No picture'))),
      'image/png'
    )
  );
}

export async function copyPicture(
  window: HostWindow,
  source: Blob | Promise<Blob>,
  media?: EvidenceMediaPort
): Promise<boolean> {
  const png = Promise.resolve(source).then((blob) =>
    asPng(window, blob, media)
  );
  void png.catch(() => undefined);
  try {
    let item: ClipboardItem;
    try {
      item = new window.ClipboardItem({ 'image/png': png });
    } catch {
      item = new window.ClipboardItem({ 'image/png': await png });
    }
    await window.navigator.clipboard.write([item]);
    return true;
  } catch {
    return false;
  }
}

export type AnnotatorPalette = Readonly<Record<AnnotationInk, string>> & {
  readonly contrast: string;
};

export function resolveAnnotatorPalette(view: Window): AnnotatorPalette {
  const root = view.getComputedStyle(view.document.documentElement);
  const body = view.getComputedStyle(view.document.body);
  const read = (token: string, fallback: string): string =>
    root.getPropertyValue(token).trim() || fallback;
  return {
    red: read(ANNOTATION_INK_TOKENS.red, body.color),
    amber: read(ANNOTATION_INK_TOKENS.amber, body.color),
    sky: read(ANNOTATION_INK_TOKENS.sky, body.color),
    green: read(ANNOTATION_INK_TOKENS.green, body.color),
    contrast: read('--ui-color-surface', body.backgroundColor),
  };
}

function traceFreehand(
  context: CanvasRenderingContext2D,
  points: readonly NormalizedPoint[],
  size: CanvasSize
): void {
  const first = points[0];
  if (!first) return;
  context.beginPath();
  context.moveTo(first.x * size.width, first.y * size.height);
  if (points.length === 1) {
    context.lineTo(first.x * size.width + 0.1, first.y * size.height + 0.1);
    return;
  }
  for (let i = 1; i < points.length - 1; i += 1) {
    const current = points[i];
    const next = points[i + 1];
    if (!current || !next) continue;
    context.quadraticCurveTo(
      current.x * size.width,
      current.y * size.height,
      ((current.x + next.x) / 2) * size.width,
      ((current.y + next.y) / 2) * size.height
    );
  }
  const last = points.at(-1);
  if (last) context.lineTo(last.x * size.width, last.y * size.height);
}

function paintBlurStroke(args: {
  readonly document: Document;
  readonly context: CanvasRenderingContext2D;
  readonly stroke: AnnotationStroke;
  readonly size: CanvasSize;
}): void {
  const { document, context, stroke, size } = args;
  const rect = strokePixelRect(stroke, size);
  if (!rect || rect.width < 4 || rect.height < 4) return;
  const sx = Math.max(0, Math.floor(rect.x));
  const sy = Math.max(0, Math.floor(rect.y));
  const sw = Math.min(size.width - sx, Math.ceil(rect.width));
  const sh = Math.min(size.height - sy, Math.ceil(rect.height));
  if (sw < 2 || sh < 2) return;
  const block = Math.max(6, Math.round(Math.min(size.width, size.height) / 45));
  const tiny = document.createElement('canvas');
  tiny.width = Math.max(1, Math.round(sw / block));
  tiny.height = Math.max(1, Math.round(sh / block));
  tiny
    .getContext('2d')
    ?.drawImage(context.canvas, sx, sy, sw, sh, 0, 0, tiny.width, tiny.height);
  context.save();
  context.imageSmoothingEnabled = false;
  context.drawImage(tiny, 0, 0, tiny.width, tiny.height, sx, sy, sw, sh);
  context.restore();
}

function paintShapeGeometry(
  context: CanvasRenderingContext2D,
  stroke: AnnotationStroke,
  size: CanvasSize
): void {
  if (stroke.tool === 'rect') {
    const rect = strokePixelRect(stroke, size);
    if (rect && (rect.width >= 2 || rect.height >= 2))
      context.strokeRect(rect.x, rect.y, rect.width, rect.height);
    return;
  }
  if (stroke.tool === 'arrow') {
    const arrow = arrowEndpoints(stroke, size);
    if (!arrow) return;
    context.beginPath();
    context.moveTo(arrow.x1, arrow.y1);
    context.lineTo(arrow.x2, arrow.y2);
    context.moveTo(arrow.x2, arrow.y2);
    context.lineTo(arrow.leftX, arrow.leftY);
    context.moveTo(arrow.x2, arrow.y2);
    context.lineTo(arrow.rightX, arrow.rightY);
    context.stroke();
    return;
  }
  traceFreehand(context, stroke.points, size);
  context.stroke();
}

function paintVectorStroke(args: {
  readonly context: CanvasRenderingContext2D;
  readonly stroke: AnnotationStroke;
  readonly size: CanvasSize;
  readonly palette: AnnotatorPalette;
}): void {
  const { context, stroke, size, palette } = args;
  const scale = Math.max(1, Math.min(size.width, size.height) / 420);
  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  if (stroke.tool === 'highlight') {
    context.globalAlpha = 0.36;
    context.strokeStyle = palette[stroke.ink];
    context.lineWidth = 16 * scale;
    traceFreehand(context, stroke.points, size);
    context.stroke();
    context.restore();
    return;
  }
  context.strokeStyle = palette.contrast;
  context.lineWidth = 5.5 * scale;
  paintShapeGeometry(context, stroke, size);
  context.strokeStyle = palette[stroke.ink];
  context.lineWidth = 3.2 * scale;
  paintShapeGeometry(context, stroke, size);
  context.restore();
}

export function renderAnnotationCanvas(args: {
  readonly document: Document;
  readonly canvas: HTMLCanvasElement;
  readonly image: HTMLImageElement;
  readonly strokes: readonly AnnotationStroke[];
  readonly palette: AnnotatorPalette;
}): void {
  const { document, canvas, image, strokes, palette } = args;
  const context = canvas.getContext('2d');
  if (!context || canvas.width <= 0 || canvas.height <= 0) return;
  const size: CanvasSize = { width: canvas.width, height: canvas.height };
  context.clearRect(0, 0, size.width, size.height);
  context.drawImage(image, 0, 0, size.width, size.height);
  for (const stroke of strokes) {
    if (stroke.tool === 'blur')
      paintBlurStroke({ document, context, stroke, size });
    else paintVectorStroke({ context, stroke, size, palette });
  }
}

function drawPickerBox(args: {
  readonly context: CanvasRenderingContext2D;
  readonly box: ScreenBox;
  readonly color: string;
  readonly contrast: string;
  readonly badge?: string | undefined;
}): void {
  const { context, box, color, contrast, badge } = args;
  context.save();
  context.strokeStyle = contrast;
  context.lineWidth = 4;
  context.strokeRect(box.x, box.y, box.width, box.height);
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.strokeRect(box.x, box.y, box.width, box.height);
  if (badge) {
    const cx = Math.max(12, box.x);
    const cy = Math.max(12, box.y);
    context.beginPath();
    context.arc(cx, cy, 11, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = contrast;
    context.stroke();
    context.fillStyle = contrast;
    context.font = '700 11px system-ui, -apple-system, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(badge, cx, cy + 0.5);
  }
  context.restore();
}

export function renderPickerCanvas(
  canvas: HTMLCanvasElement,
  hovered: BugReportSubject | null,
  pins: readonly BugReportAnnotation[]
): void {
  const view = canvas.ownerDocument.defaultView;
  if (!view) return;
  const dpr = Math.min(view.devicePixelRatio || 1, 2);
  const width = Math.max(1, view.innerWidth);
  const height = Math.max(1, view.innerHeight);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  const palette = resolveAnnotatorPalette(view);
  if (hovered) {
    drawPickerBox({
      context,
      box: hovered.box,
      color: palette.sky,
      contrast: palette.contrast,
    });
  }
  for (const pin of pins) {
    drawPickerBox({
      context,
      box: pin.subject.box,
      color: palette.red,
      contrast: palette.contrast,
      badge: String(pin.index),
    });
  }
}

export function exportAnnotatedCanvas(
  canvas: HTMLCanvasElement,
  quality = 0.86
): Promise<ScreenshotFile | null> {
  return encodeCanvas(canvas, undefined, quality);
}

export function loadCanvasImage(
  url: string,
  maxEdge: number,
  onLoaded: (image: HTMLImageElement, dims: CanvasSize) => void
): () => void {
  let cancelled = false;
  const next = new Image();
  next.crossOrigin = 'anonymous';
  next.onload = () => {
    if (cancelled) return;
    const dims = fitCanvasSize(
      next.naturalWidth || next.width || 640,
      next.naturalHeight || next.height || 480,
      maxEdge
    );
    onLoaded(next, dims);
  };
  next.src = url;
  return () => {
    cancelled = true;
    next.onload = null;
  };
}

type EvidenceScreenshot = {
  readonly id: string;
  readonly url: string | null;
  readonly annotated?: boolean | undefined;
};

export type EvidenceDraft = {
  readonly phase: 'draft' | 'sending' | 'done';
  readonly screenshots: readonly EvidenceScreenshot[];
  readonly attachments: readonly {
    readonly id: string;
    readonly name: string;
    readonly size: number;
  }[];
  readonly adding: number;
  readonly compressing?: boolean | undefined;
  readonly category?: FeedbackCategory | null | undefined;
  readonly annotations?: readonly BugReportAnnotation[] | undefined;
  onRemoveAttachment(id: string): void;
  onRemoveScreenshot(id: string): void;
  onAnnotateScreenshot?: ((id: string) => void) | undefined;
  onCaptureScreen?: (() => void) | undefined;
  onPickElements?: (() => void) | undefined;
  onRemoveAnnotation?: ((index: number) => void) | undefined;
  onSelectCategory?: ((category: FeedbackCategory | null) => void) | undefined;
  onSend(): void;
};

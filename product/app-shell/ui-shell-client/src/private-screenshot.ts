import { assert } from '@platform/assert-shared/singleton';
import {
  type AnnotationStroke,
  type CanvasSize,
  fitCanvasSize,
  strokePixelRect,
} from '@product/feedback-shared/annotation';
import type {
  EvidenceMediaPort,
  ScreenshotAnnotationMark,
  ScreenshotOptions,
  ScreenshotPort,
} from '@product/feedback-shared/evidence';
import type { ScreenshotFile } from '@product/feedback-shared/screenshots';
import type { ScreenBox } from '@product/feedback-shared/types';
import { EXCLUDED_SELECTOR, PRIVATE_REGIONS } from './private-content-host';

type BrowserWindow = Window & typeof globalThis;

type NativeCaptureResult = {
  readonly base64?: unknown;
  readonly contentType?: unknown;
};

type NativeCapturePlugin = {
  captureScreen(options: {
    readonly maxWidth: number;
    readonly quality: number;
  }): Promise<NativeCaptureResult>;
};

const MAX_WIDTH = 1280;
const QUALITY = 0.82;
const ASSET_TIMEOUT_MS = 750;
const IMAGE_REDRAW_INTERVAL_MS = 16;
const MAX_WEBKIT_REDRAWS = 2;
const CLONE_SLICE_MS = 8;
const MARK_PX = 3;
const BADGE_RADIUS_PX = 12;
const CSS_IMAGE_PROPERTIES = [
  'background-image',
  'border-image-source',
  '-webkit-border-image',
  '-webkit-mask-image',
  'list-style-image',
] as const;

const library = () => import('modern-screenshot');

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Screenshot capture aborted');
}

function escapeCssDataUrls(value: string): string {
  if (!value.includes('data:')) return value;
  let result = '';
  let cursor = 0;
  for (let step = 0; step < value.length && cursor < value.length; step += 1) {
    const start = value.indexOf('url(', cursor);
    if (start === -1) return result + value.slice(cursor);
    const quote = value[start + 4];
    if (
      (quote !== '"' && quote !== "'") ||
      !value.startsWith('data:', start + 5)
    ) {
      result += value.slice(cursor, start + 4);
      cursor = start + 4;
      continue;
    }
    const end = value.indexOf(quote, start + 5);
    if (end === -1) return result + value.slice(cursor);
    const inner = value.slice(start + 5, end);
    const escaped =
      quote === '"'
        ? inner.replaceAll("'", '%27')
        : inner.replaceAll('"', '%22');
    result += value.slice(cursor, start + 5) + escaped + quote;
    cursor = end + 1;
  }
  return result;
}

function normalizeClonedNodeCssUrls(node: Node, view: BrowserWindow): void {
  if (!(node instanceof view.HTMLElement)) return;
  for (const property of CSS_IMAGE_PROPERTIES) {
    const value = node.style.getPropertyValue(property);
    if (!value || !value.includes('data:')) continue;
    const escaped = escapeCssDataUrls(value);
    if (escaped !== value)
      node.style.setProperty(
        property,
        escaped,
        node.style.getPropertyPriority(property)
      );
  }
}

type MarkPalette = {
  readonly accent: string;
  readonly contrast: string;
};

function markPalette(view: Window): MarkPalette {
  const root = view.getComputedStyle(view.document.documentElement);
  const body = view.getComputedStyle(view.document.body);
  const accent =
    root.getPropertyValue('--color-destructive').trim() ||
    root.getPropertyValue('--ui-color-destructive').trim() ||
    body.color;
  const contrast =
    root.getPropertyValue('--ui-color-on-warning').trim() ||
    root.getPropertyValue('--ui-color-surface').trim() ||
    body.backgroundColor;
  return { accent, contrast };
}

function drawBadge(args: {
  readonly context: CanvasRenderingContext2D;
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly scale: number;
  readonly palette: MarkPalette;
}): void {
  const { context, x, y, label, scale, palette } = args;
  const radius = BADGE_RADIUS_PX * scale;
  const cx = Math.max(radius + 2, x);
  const cy = Math.max(radius + 2, y);
  context.save();
  context.beginPath();
  context.arc(cx, cy, radius, 0, Math.PI * 2);
  context.fillStyle = palette.accent;
  context.fill();
  context.lineWidth = 2 * scale;
  context.strokeStyle = palette.contrast;
  context.stroke();
  context.fillStyle = palette.contrast;
  context.font = `700 ${Math.round(12 * scale)}px system-ui, -apple-system, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(label, cx, cy + 0.5 * scale);
  context.restore();
}

export function drawMarkBox(args: {
  readonly context: CanvasRenderingContext2D;
  readonly scale: number;
  readonly palette: MarkPalette;
  readonly box: ScreenBox;
  readonly label?: string | undefined;
}): void {
  const { context, scale, palette, box, label } = args;
  const inset = (MARK_PX / 2) * scale;
  const rx = box.x * scale - inset;
  const ry = box.y * scale - inset;
  const rw = box.width * scale + inset * 2;
  const rh = box.height * scale + inset * 2;
  context.save();
  context.strokeStyle = palette.contrast;
  context.lineWidth = (MARK_PX + 2) * scale;
  context.strokeRect(rx, ry, rw, rh);
  context.strokeStyle = palette.accent;
  context.lineWidth = MARK_PX * scale;
  context.strokeRect(rx, ry, rw, rh);
  context.restore();
  if (label) {
    drawBadge({ context, x: rx, y: ry, label, scale, palette });
  }
}

export function paintBlurStroke(args: {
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

function applyMarks(
  canvas: HTMLCanvasElement,
  view: Window,
  width: number,
  options: ScreenshotOptions | undefined
): void {
  const context = canvas.getContext('2d');
  if (!context || width <= 0) return;
  const scale = canvas.width / width;
  const palette = markPalette(view);
  const marks: readonly ScreenshotAnnotationMark[] =
    options?.marks && options.marks.length > 0
      ? options.marks
      : options?.highlight
        ? [{ box: options.highlight }]
        : [];
  for (const item of marks) {
    drawMarkBox({
      context,
      scale,
      palette,
      box: item.box,
      label: item.label,
    });
  }
}

function isNativeCaptureResult(value: unknown): value is NativeCaptureResult {
  return typeof value === 'object' && value !== null;
}

function nativeCapturePlugin(view: BrowserWindow): NativeCapturePlugin | null {
  const cap: unknown = Reflect.get(view, 'Capacitor');
  if (typeof cap !== 'object' || cap === null) return null;
  const isNative: unknown = Reflect.get(cap, 'isNativePlatform');
  if (typeof isNative !== 'function' || !isNative.call(cap)) return null;
  const plugins: unknown = Reflect.get(cap, 'Plugins');
  if (typeof plugins !== 'object' || plugins === null) return null;
  const plugin: unknown = Reflect.get(plugins, 'FeedbackCapture');
  if (typeof plugin !== 'object' || plugin === null) return null;
  const fn: unknown = Reflect.get(plugin, 'captureScreen');
  if (typeof fn !== 'function') return null;
  return {
    captureScreen: async (opts) => {
      const value: unknown = await Promise.resolve(fn.call(plugin, opts));
      return isNativeCaptureResult(value) ? value : {};
    },
  };
}

function decodeBase64(
  view: BrowserWindow,
  encoded: string
): Uint8Array<ArrayBuffer> {
  if (typeof Uint8Array.fromBase64 === 'function')
    return Uint8Array.fromBase64(encoded);
  const binary = view.atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hidePrivateRegions(document: Document): () => void {
  const saved: Array<readonly [HTMLElement, string]> = [];
  for (const node of document.querySelectorAll<HTMLElement>(PRIVATE_REGIONS)) {
    saved.push([node, node.style.visibility]);
    node.style.visibility = 'hidden';
  }
  return () => {
    for (const [node, visibility] of saved) {
      node.style.visibility = visibility;
    }
  };
}

async function annotateNativeBytes(args: {
  readonly document: Document;
  readonly view: BrowserWindow;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly contentType: string;
  readonly options: ScreenshotOptions | undefined;
}): Promise<ScreenshotFile | null> {
  const { document, view, bytes, contentType, options } = args;
  const hasMarks =
    Boolean(options?.highlight) || (options?.marks?.length ?? 0) > 0;
  if (!hasMarks) return { contentType, bytes };
  if (typeof view.createImageBitmap !== 'function')
    return { contentType, bytes };
  const blob = new Blob([bytes], { type: contentType });
  const bitmap = await view.createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  try {
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }
  applyMarks(canvas, view, view.innerWidth, options);
  return encodeCanvas(canvas, options?.signal);
}

async function maskedNativeCapture(
  document: Document,
  view: BrowserWindow,
  options: ScreenshotOptions | undefined
): Promise<NativeCaptureResult | null> {
  const plugin = nativeCapturePlugin(view);
  if (!plugin || options?.signal?.aborted) return null;
  const restore = hidePrivateRegions(document);
  try {
    await nextFrame(view, options?.signal);
    if (options?.signal?.aborted) return null;
    return await plugin.captureScreen({
      maxWidth: MAX_WIDTH,
      quality: QUALITY,
    });
  } finally {
    restore();
  }
}

async function tryNativeCapture(
  document: Document,
  view: BrowserWindow,
  options: ScreenshotOptions | undefined,
  media?: EvidenceMediaPort
): Promise<ScreenshotFile | null> {
  try {
    const result = await maskedNativeCapture(document, view, options);
    if (options?.signal?.aborted || typeof result?.base64 !== 'string')
      return null;
    const decoded = await media?.decodeNative(result.base64, options?.signal);
    if (options?.signal?.aborted) return null;
    const bytes = decoded ?? decodeBase64(view, result.base64);
    const contentType =
      typeof result.contentType === 'string' &&
      result.contentType.startsWith('image/')
        ? result.contentType
        : 'image/jpeg';
    return await annotateNativeBytes({
      document,
      view,
      bytes,
      contentType,
      options,
    });
  } catch {
    return null;
  }
}

function yieldToMain(view: Window): Promise<void> {
  return new Promise((resolve) => {
    view.setTimeout(resolve, 0);
  });
}

function nextFrame(view: Window, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = (): void => resolve();
    signal?.addEventListener('abort', onAbort, { once: true });
    const onFrame = (): void => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    if (typeof view.requestAnimationFrame === 'function')
      view.requestAnimationFrame(onFrame);
    else view.setTimeout(onFrame, 0);
  });
}

async function afterPaint(view: Window, signal?: AbortSignal): Promise<void> {
  await nextFrame(view, signal);
  await nextFrame(view, signal);
  if (!signal?.aborted) await yieldToMain(view);
}

function createCaptureOptions(
  document: Document,
  view: BrowserWindow,
  signal: AbortSignal | undefined
) {
  const width = view.innerWidth;
  const height = view.innerHeight;
  let sliceStart = view.performance.now();
  return {
    width,
    height,
    timeout: ASSET_TIMEOUT_MS,
    drawImageInterval: IMAGE_REDRAW_INTERVAL_MS,
    scale:
      width > 0
        ? Math.min(view.devicePixelRatio || 1, MAX_WIDTH / width)
        : view.devicePixelRatio || 1,
    backgroundColor: view.getComputedStyle(document.body).backgroundColor,
    style: {
      transform: `translate(${-view.scrollX}px, ${-view.scrollY}px)`,
    },
    features: { copyScrollbar: false },
    autoDestruct: false,
    fetchFn: signal
      ? (): Promise<false> => {
          throwIfAborted(signal);
          return Promise.resolve(false);
        }
      : null,
    filter: (node: Node) =>
      !signal?.aborted &&
      (!(node instanceof view.Element) || !node.matches(EXCLUDED_SELECTOR)),
    onCloneEachNode: async (cloned: Node) => {
      throwIfAborted(signal);
      normalizeClonedNodeCssUrls(cloned, view);
      if (view.performance.now() - sliceStart >= CLONE_SLICE_MS) {
        await yieldToMain(view);
        throwIfAborted(signal);
        sliceStart = view.performance.now();
      }
    },
    onCloneNode: () => {
      throwIfAborted(signal);
    },
    onEmbedNode: () => {
      throwIfAborted(signal);
    },
  };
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

export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  signal?: AbortSignal,
  quality = QUALITY,
  maxBytes?: number
): Promise<ScreenshotFile | null> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', quality)
  );
  if (!blob || signal?.aborted) return null;
  if (maxBytes !== undefined && (!blob.size || blob.size > maxBytes))
    return null;
  const buffer = await blob.arrayBuffer();
  if (signal?.aborted) return null;
  assert.nonNegativeInteger(
    buffer.byteLength,
    'encoded screenshot buffer length must be non-negative'
  );
  return {
    contentType: 'image/jpeg',
    bytes: new Uint8Array(buffer),
  };
}

async function capture(
  document: Document,
  options: ScreenshotOptions | undefined,
  media?: EvidenceMediaPort
): Promise<ScreenshotFile | null> {
  const view = document.defaultView;
  const signal = options?.signal;
  if (!view || signal?.aborted) return null;
  const native = await tryNativeCapture(document, view, options, media);
  if (native !== null || signal?.aborted) return native;
  const [module] = await Promise.all([library(), afterPaint(view, signal)]);
  if (signal?.aborted) return null;
  const { createContext, destroyContext, domToCanvas } = module;
  const captureOptions = createCaptureOptions(document, view, signal);
  const context = await createContext(document.documentElement, captureOptions);
  context.onCreateForeignObjectSvg = () => {
    throwIfAborted(signal);
    context.drawImageCount = Math.min(
      context.drawImageCount,
      MAX_WEBKIT_REDRAWS
    );
  };
  try {
    throwIfAborted(signal);
    const canvas = await domToCanvas(context);
    throwIfAborted(signal);
    applyMarks(canvas, view, captureOptions.width, options);
    return await encodeCanvas(canvas, signal);
  } finally {
    destroyContext(context);
  }
}

export function browserScreenshotPort(
  document: Document,
  media?: EvidenceMediaPort
): ScreenshotPort & {
  prepare(): void;
} {
  return {
    capture: (options) => capture(document, options, media).catch(() => null),
    prepare: () => void library().catch(() => undefined),
  };
}

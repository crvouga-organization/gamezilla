// @io-wall-ok filesystem
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  computePatchHotspots,
  type DefectEmbeddingBank,
  evaluateDefectFeedback,
  type HighlightedElement,
  highlightUiElements,
  type PatchHotspot,
} from '../src/feedback';
import type { DecodedPromptBank, ManifestScenario } from '../src/manifest';
import {
  computeSlidingWindows,
  extractClipChwCrop,
  type SlidingWindowPlan,
  UICLIP_IMAGE_SIZE,
} from '../src/preprocess';
import type { ScreenScoreRecord, ScreenTimings } from '../src/report';
import { decodeFloat32Base64, scoreAgainstPrompts } from '../src/scoring';
import type { captureStoryFrame } from './browser-pool';
import type { VisionEncodingResult } from './vision-batcher';

export type CapturedFrame = Awaited<ReturnType<typeof captureStoryFrame>>;

export type ScoredOutcome = {
  readonly record: ScreenScoreRecord;
  readonly highlight: HighlightCandidate;
};

export type HighlightCandidate = {
  readonly key: string;
  readonly score: number;
  readonly width: number;
  readonly height: number;
  readonly png: Buffer;
  readonly hotspots: readonly PatchHotspot[];
  readonly elements: readonly HighlightedElement[];
};

export function recordHighlight(
  candidates: HighlightCandidate[],
  candidate: HighlightCandidate,
  limit: number
): void {
  if (limit <= 0) return;
  candidates.push(candidate);
  candidates.sort((left, right) => left.score - right.score);
  if (candidates.length > limit) candidates.length = limit;
}

export type PreparedCropBatch = {
  readonly crops: readonly Float32Array[];
  readonly width: number;
  readonly height: number;
  readonly plan: SlidingWindowPlan;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function readPngDimensions(
  buffer: Uint8Array
): { readonly width: number; readonly height: number } | null {
  if (buffer.byteLength < 24) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (buffer[i] !== PNG_SIGNATURE[i]) return null;
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, 24);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  return width > 0 && height > 0 ? { width, height } : null;
}

export async function screenshotToClipCrops(
  pngBuffer: Uint8Array,
  imageSize = UICLIP_IMAGE_SIZE
): Promise<PreparedCropBatch> {
  const fastDims = readPngDimensions(pngBuffer);
  const dims = fastDims ?? (await sharp(pngBuffer).metadata());
  const width = dims.width ?? 0;
  const height = dims.height ?? 0;
  if (width <= 0 || height <= 0) {
    throw new Error('Captured screenshot has invalid dimensions');
  }
  const plan = computeSlidingWindows(width, height, imageSize);
  const resized = await sharp(pngBuffer)
    .resize(plan.resizedWidth, plan.resizedHeight, {
      fit: 'fill',
      kernel: sharp.kernel.cubic,
    })
    .removeAlpha()
    .raw()
    .toBuffer();
  const crops = plan.crops.map((box) =>
    extractClipChwCrop(resized, plan.resizedWidth, box)
  );
  return { crops, width, height, plan };
}

export function safeScreenshotName(key: string): string {
  return `${key.replace(/[^a-zA-Z0-9._-]+/g, '_')}.png`;
}

export function writeRawScreenshot(
  dir: string,
  key: string,
  png: Buffer
): string {
  mkdirSync(dir, { recursive: true });
  const fileName = safeScreenshotName(key);
  writeFileSync(join(dir, fileName), png);
  return fileName;
}

function resolvePromptEmbeddings(
  scenario: ManifestScenario,
  promptBank: DecodedPromptBank | null
): { readonly posEmb: Float32Array; readonly negEmb: Float32Array } {
  if (promptBank) {
    const pair = promptBank[scenario.formFactor];
    return { posEmb: pair.positive, negEmb: pair.negative };
  }
  if (scenario.posEmbedding && scenario.negEmbedding) {
    return {
      posEmb: decodeFloat32Base64(scenario.posEmbedding),
      negEmb: decodeFloat32Base64(scenario.negEmbedding),
    };
  }
  throw new Error(`Missing prompt embeddings for ${scenario.key}`);
}

export function toScreenTimings(
  frame: CapturedFrame,
  cropMs: number,
  inferenceWaitMs: number,
  totalMs: number
): ScreenTimings {
  return {
    navMs: Math.round(frame.navMs),
    readyMs: Math.round(frame.readyMs),
    fontsMs: Math.round(frame.fontsMs),
    domMs: Math.round(frame.domMs),
    geometryMs: Math.round(frame.geometryMs),
    screenshotMs: Math.round(frame.screenshotMs),
    cropMs: Math.round(cropMs),
    inferenceWaitMs: Math.round(inferenceWaitMs),
    totalMs,
  };
}

function captureDurationMs(frame: CapturedFrame): number {
  return Math.round(
    frame.navMs +
      frame.readyMs +
      frame.fontsMs +
      frame.domMs +
      frame.geometryMs +
      frame.screenshotMs
  );
}

export function buildScoredOutcome(options: {
  readonly scenario: ManifestScenario;
  readonly frame: CapturedFrame;
  readonly prepared: PreparedCropBatch;
  readonly encoded: VisionEncodingResult;
  readonly promptBank: DecodedPromptBank | null;
  readonly defectBank: DefectEmbeddingBank;
  readonly timings: ScreenTimings;
  readonly rawScreenshot?: string;
}): ScoredOutcome {
  const { scenario, frame, prepared, encoded, defectBank } = options;
  const { posEmb, negEmb } = resolvePromptEmbeddings(
    scenario,
    options.promptBank
  );
  const scored = scoreAgainstPrompts(encoded.imageEmbedding, posEmb, negEmb);
  const hotspots = computePatchHotspots({
    patchEmbeddings: encoded.patchEmbeddings,
    plan: prepared.plan,
    origWidth: prepared.width,
    origHeight: prepared.height,
    posEmbedding: posEmb,
    negEmbedding: negEmb,
    bank: defectBank,
  });
  const elements = highlightUiElements(frame.domElements, hotspots);
  return {
    highlight: {
      key: scenario.key,
      score: scored.score,
      width: prepared.width,
      height: prepared.height,
      png: frame.png,
      hotspots,
      elements,
    },
    record: {
      key: scenario.key,
      storyId: scenario.storyId,
      title: scenario.title,
      storyName: scenario.storyName,
      width: scenario.width,
      height: scenario.height,
      caption: scenario.caption,
      crops: prepared.crops.length,
      ...scored,
      captureMs: captureDurationMs(frame),
      timings: options.timings,
      feedbackWords: evaluateDefectFeedback(encoded.imageEmbedding, defectBank),
      highlightedElements: elements,
      hotspots: hotspots.slice(0, 6),
      layoutViolations: frame.layoutViolations,
      ...(options.rawScreenshot
        ? { rawScreenshot: options.rawScreenshot }
        : {}),
    },
  };
}

type RgbColor = readonly [number, number, number];

function blendPixel(
  rgba: Uint8Array,
  offset: number,
  color: RgbColor,
  alpha: number
): void {
  const inv = 1 - alpha;
  rgba[offset] = Math.round((rgba[offset] ?? 0) * inv + color[0] * alpha);
  rgba[offset + 1] = Math.round(
    (rgba[offset + 1] ?? 0) * inv + color[1] * alpha
  );
  rgba[offset + 2] = Math.round(
    (rgba[offset + 2] ?? 0) * inv + color[2] * alpha
  );
}

function tintRect(
  rgba: Uint8Array,
  dims: { readonly width: number; readonly height: number },
  box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  style: { readonly color: RgbColor; readonly alpha: number }
): void {
  const x0 = Math.max(0, box.x);
  const y0 = Math.max(0, box.y);
  const x1 = Math.min(dims.width, box.x + box.width);
  const y1 = Math.min(dims.height, box.y + box.height);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      blendPixel(rgba, (y * dims.width + x) * 4, style.color, style.alpha);
    }
  }
}

function strokeRect(
  rgba: Uint8Array,
  dims: { readonly width: number; readonly height: number },
  box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  color: RgbColor
): void {
  const border = 3;
  tintRect(rgba, dims, { ...box, height: border }, { color, alpha: 0.95 });
  tintRect(
    rgba,
    dims,
    {
      x: box.x,
      y: box.y + box.height - border,
      width: box.width,
      height: border,
    },
    { color, alpha: 0.95 }
  );
  tintRect(rgba, dims, { ...box, width: border }, { color, alpha: 0.95 });
  tintRect(
    rgba,
    dims,
    {
      x: box.x + box.width - border,
      y: box.y,
      width: border,
      height: box.height,
    },
    { color, alpha: 0.95 }
  );
}

const ELEMENT_COLORS: readonly RgbColor[] = [
  [239, 68, 68],
  [249, 115, 22],
  [249, 115, 22],
  [250, 204, 21],
  [250, 204, 21],
];

export async function renderHighlightOverlayPng(options: {
  readonly pngBuffer: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly hotspots: readonly PatchHotspot[];
  readonly elements: readonly HighlightedElement[];
  readonly maxWidth?: number;
}): Promise<Buffer> {
  const { data, info } = await sharp(options.pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rgba = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const dims = { width: info.width, height: info.height };
  const topPatches = options.hotspots.slice(0, 6);
  const maxHeat = topPatches[0]?.heat ?? 1;
  const minHeat = topPatches[topPatches.length - 1]?.heat ?? 0;
  const span = Math.max(0.01, maxHeat - minHeat);
  for (const patch of topPatches) {
    const norm = Math.min(1, Math.max(0.25, (patch.heat - minHeat) / span));
    tintRect(rgba, dims, patch, {
      color: [239, 68, 68],
      alpha: 0.14 + norm * 0.22,
    });
  }
  options.elements.slice(0, 5).forEach((el, index) => {
    const color = ELEMENT_COLORS[index] ?? [250, 204, 21];
    strokeRect(rgba, dims, el, color);
  });
  return sharp(rgba, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .resize({ width: options.maxWidth ?? 480, withoutEnlargement: true })
    .png({ compressionLevel: 9, palette: true })
    .toBuffer();
}

export async function writeHighlightOverlays(
  outDir: string,
  candidates: readonly HighlightCandidate[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (candidates.length === 0) return map;
  const dir = join(outDir, 'highlights');
  mkdirSync(dir, { recursive: true });
  for (const item of candidates) {
    const fileName = `${item.key.replace(/[^a-zA-Z0-9._-]+/g, '_')}.png`;
    const rendered = await renderHighlightOverlayPng({
      pngBuffer: item.png,
      width: item.width,
      height: item.height,
      hotspots: item.hotspots,
      elements: item.elements,
    });
    writeFileSync(join(dir, fileName), rendered);
    map.set(item.key, `highlights/${fileName}`);
  }
  return map;
}

// @io-wall-ok filesystem
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluateScreenStage1 } from '@pkgs/ui-quality-shared-ts/evaluate';
import { scopeElementsToActiveModal } from '@pkgs/ui-quality-shared-ts/modal-scope';
import {
  computeSlidingWindows,
  extractClipChwCrop,
  type SlidingWindowPlan,
  UICLIP_IMAGE_SIZE,
} from '@pkgs/ui-quality-shared-ts/preprocess';
import type { RawRgbaFrame } from '@pkgs/ui-quality-shared-ts/types';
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
  readonly pixels: RawRgbaFrame;
};

export async function screenshotToClipCrops(
  pngBuffer: Uint8Array,
  imageSize = UICLIP_IMAGE_SIZE
): Promise<PreparedCropBatch> {
  const decoded = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = decoded.info;
  if (width <= 0 || height <= 0) {
    throw new Error('Captured screenshot has invalid dimensions');
  }
  const rgba = new Uint8Array(
    decoded.data.buffer,
    decoded.data.byteOffset,
    decoded.data.byteLength
  );
  const plan = computeSlidingWindows(width, height, imageSize);
  const resized = await sharp(rgba, {
    raw: { width, height, channels: 4 },
  })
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
  return {
    crops,
    width,
    height,
    plan,
    pixels: { width, height, data: rgba },
  };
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

function runStage1ForFrame(
  scenario: ManifestScenario,
  frame: CapturedFrame,
  prepared: PreparedCropBatch
) {
  return evaluateScreenStage1({
    key: scenario.key,
    storyId: scenario.storyId,
    title: scenario.title,
    storyName: scenario.storyName,
    width: scenario.width,
    height: scenario.height,
    pixels: prepared.pixels,
    domElements: frame.domBundle.domElements,
    geometrySnapshot: frame.geometrySnapshot,
    probePoints: frame.probePoints,
    probeResults: frame.probeResults,
    a11yFailures: frame.a11yFailures,
    textSamples: frame.domBundle.textSamples,
    surfaceSamples: frame.domBundle.surfaceSamples,
    runtimeSignals: frame.runtimeSignals,
    typographySamples: frame.domBundle.typographySamples,
    keyValueRows: frame.domBundle.keyValueRows,
  });
}

type ScoredOutcomeInput = {
  readonly scenario: ManifestScenario;
  readonly frame: CapturedFrame;
  readonly prepared: PreparedCropBatch;
  readonly encoded: VisionEncodingResult;
  readonly promptBank: DecodedPromptBank | null;
  readonly defectBank: DefectEmbeddingBank;
  readonly timings: ScreenTimings;
  readonly rawScreenshot?: string;
};

function assembleScoreRecord(params: {
  readonly input: ScoredOutcomeInput;
  readonly stage1: ReturnType<typeof evaluateScreenStage1>;
  readonly scored: ReturnType<typeof scoreAgainstPrompts>;
  readonly hotspots: readonly PatchHotspot[];
  readonly elements: readonly HighlightedElement[];
}): ScreenScoreRecord {
  const { scenario, frame, prepared, encoded, defectBank } = params.input;
  return {
    key: scenario.key,
    storyId: scenario.storyId,
    globals: scenario.globals,
    title: scenario.title,
    storyName: scenario.storyName,
    width: scenario.width,
    height: scenario.height,
    caption: scenario.caption,
    crops: prepared.crops.length,
    ...params.scored,
    nonBgInkRatio: params.stage1.nonBgInkRatio,
    captureMs: captureDurationMs(frame),
    timings: params.input.timings,
    feedbackWords: evaluateDefectFeedback(encoded.imageEmbedding, defectBank),
    highlightedElements: params.elements,
    hotspots: params.hotspots.slice(0, 6),
    violations: params.stage1.violations,
    warnings: params.stage1.warnings,
    ...(params.input.rawScreenshot
      ? { rawScreenshot: params.input.rawScreenshot }
      : {}),
  };
}

export function buildScoredOutcome(options: ScoredOutcomeInput): ScoredOutcome {
  const { scenario, frame, prepared, encoded, defectBank } = options;
  const stage1 = runStage1ForFrame(scenario, frame, prepared);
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
  const elements = highlightUiElements(
    scopeElementsToActiveModal(
      frame.domBundle.domElements,
      frame.geometrySnapshot
    ),
    hotspots
  );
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
    record: assembleScoreRecord({
      input: options,
      stage1,
      scored,
      hotspots,
      elements,
    }),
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

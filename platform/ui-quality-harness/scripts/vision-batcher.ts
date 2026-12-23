// @io-wall-ok timers

import { averageAndNormalizeEmbeddings } from '@platform/experience-coverage-harness/scoring';
import * as ort from 'onnxruntime-node';
import { CLIP_DIMS } from '../src/transformer-ops';

const CROP_FLOATS = 3 * CLIP_DIMS.imageSize * CLIP_DIMS.imageSize;
const PATCH_FLOATS = CLIP_DIMS.patchCount * CLIP_DIMS.projection;

export type VisionEncodingResult = {
  readonly imageEmbedding: Float32Array;
  readonly patchEmbeddings: readonly Float32Array[];
};

export type TraceEvent = {
  readonly name: string;
  readonly cat: string;
  readonly ph: 'X';
  readonly ts: number;
  readonly dur: number;
  readonly pid: number;
  readonly tid: number;
  readonly args?: Readonly<Record<string, string | number>>;
};

type PendingItem = {
  readonly crops: readonly Float32Array[];
  readonly resolve: (result: VisionEncodingResult) => void;
  readonly reject: (error: unknown) => void;
};

export type VisionBatcherStats = {
  readonly totalCrops: number;
  readonly totalBatches: number;
  readonly inferenceMs: number;
};

export type VisionBatcher = {
  readonly encode: (
    crops: readonly Float32Array[]
  ) => Promise<VisionEncodingResult>;
  readonly flush: () => Promise<void>;
  readonly stats: () => VisionBatcherStats;
};

type MutableStats = {
  totalCrops: number;
  totalBatches: number;
  inferenceMs: number;
};

function packCropTensors(
  items: readonly PendingItem[],
  cropCount: number
): Float32Array {
  const packed = new Float32Array(cropCount * CROP_FLOATS);
  let offset = 0;
  for (const item of items) {
    for (const crop of item.crops) {
      packed.set(crop, offset);
      offset += CROP_FLOATS;
    }
  }
  return packed;
}

function resolveBatchItems(
  items: readonly PendingItem[],
  flatImages: Float32Array,
  flatPatches: Float32Array | null
): void {
  let cursor = 0;
  for (const item of items) {
    const vectors: Float32Array[] = [];
    const patchEmbeddings: Float32Array[] = [];
    for (let i = 0; i < item.crops.length; i++) {
      const start = (cursor + i) * CLIP_DIMS.projection;
      vectors.push(flatImages.slice(start, start + CLIP_DIMS.projection));
      if (flatPatches) {
        const pStart = (cursor + i) * PATCH_FLOATS;
        patchEmbeddings.push(flatPatches.slice(pStart, pStart + PATCH_FLOATS));
      }
    }
    cursor += item.crops.length;
    item.resolve({
      imageEmbedding: averageAndNormalizeEmbeddings(vectors),
      patchEmbeddings,
    });
  }
}

function disposeBatchTensors(
  input: ort.Tensor | null,
  outputs: Record<string, ort.Tensor> | null
): void {
  input?.dispose();
  if (!outputs) return;
  for (const tensor of Object.values(outputs)) tensor.dispose();
}

async function executeBatch(options: {
  readonly session: ort.InferenceSession;
  readonly items: readonly PendingItem[];
  readonly stats: MutableStats;
  readonly now: () => number;
  readonly originMs: number;
  readonly onTrace?: (event: TraceEvent) => void;
}): Promise<void> {
  const cropCount = options.items.reduce(
    (sum, item) => sum + item.crops.length,
    0
  );
  if (cropCount === 0) return;
  const started = options.now();
  let input: ort.Tensor | null = null;
  let outputs: Record<string, ort.Tensor> | null = null;
  try {
    input = new ort.Tensor(
      'float32',
      packCropTensors(options.items, cropCount),
      [cropCount, 3, CLIP_DIMS.imageSize, CLIP_DIMS.imageSize]
    );
    outputs = await options.session.run({ pixel_values: input });
    const embedTensor = outputs['image_embeds'];
    if (!embedTensor || !(embedTensor.data instanceof Float32Array)) {
      throw new Error('ONNX vision session returned missing image_embeds');
    }
    const patchTensor = outputs['patch_embeds'];
    const patchData =
      patchTensor && patchTensor.data instanceof Float32Array
        ? patchTensor.data
        : null;
    const durMs = options.now() - started;
    options.stats.inferenceMs += durMs;
    options.stats.totalCrops += cropCount;
    options.stats.totalBatches += 1;
    options.onTrace?.({
      name: `onnx:batch(${String(cropCount)})`,
      cat: 'onnx',
      ph: 'X',
      ts: Math.round((started - options.originMs) * 1000),
      dur: Math.round(durMs * 1000),
      pid: 1,
      tid: 0,
      args: { crops: cropCount, screens: options.items.length },
    });
    resolveBatchItems(options.items, embedTensor.data, patchData);
  } catch (error) {
    for (const item of options.items) item.reject(error);
  } finally {
    disposeBatchTensors(input, outputs);
  }
}

export function createVisionBatcher(
  session: ort.InferenceSession,
  options: {
    readonly batchSize?: number;
    readonly maxDelayMs?: number;
    readonly now: () => number;
    readonly originMs?: number;
    readonly onTrace?: (event: TraceEvent) => void;
  }
): VisionBatcher {
  const batchSize = Math.max(1, options.batchSize ?? 16);
  const maxDelayMs = Math.max(1, options.maxDelayMs ?? 20);
  const originMs = options.originMs ?? options.now();
  const queue: PendingItem[] = [];
  const stats: MutableStats = {
    totalCrops: 0,
    totalBatches: 0,
    inferenceMs: 0,
  };
  let queuedCrops = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> = Promise.resolve();

  function drain(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (queue.length === 0) return;
    const batch = queue.splice(0, queue.length);
    queuedCrops = 0;
    inFlight = inFlight.then(() =>
      executeBatch({
        session,
        items: batch,
        stats,
        now: options.now,
        originMs,
        ...(options.onTrace ? { onTrace: options.onTrace } : {}),
      })
    );
  }

  return {
    encode: (crops) =>
      new Promise((resolve, reject) => {
        queue.push({ crops, resolve, reject });
        queuedCrops += crops.length;
        if (queuedCrops >= batchSize) drain();
        else if (timer === null) timer = setTimeout(drain, maxDelayMs);
      }),
    flush: async () => {
      drain();
      await inFlight;
    },
    stats: () => ({ ...stats }),
  };
}

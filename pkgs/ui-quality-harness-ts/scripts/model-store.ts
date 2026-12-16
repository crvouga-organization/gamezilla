// @io-wall-ok filesystem network
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import {
  buildClipTextOnnx,
  buildClipVisionOnnx,
  requiredTextWeights,
  requiredVisionWeights,
} from '../src/model-graphs';
import type { ExternalTensorRef } from '../src/onnx-proto';
import {
  parseSafetensorsHeader,
  requireFloat32Tensor,
  type SafetensorsHeader,
} from '../src/safetensors';
import type { WeightLocationMap, WeightSpec } from '../src/transformer-ops';

export const UICLIP_MODEL_ID =
  'biglab/uiclip_jitteredwebsites-2-224-paraphrased_webpairs_humanpairs';
export const UICLIP_REVISION = '505d4731b09263c07437a9022d23c800274da56b';

const CLIP_TOKENIZER_BASE =
  'https://huggingface.co/openai/clip-vit-base-patch32/resolve/3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268';
const UICLIP_WEIGHTS_URL = `https://huggingface.co/${UICLIP_MODEL_ID}/resolve/${UICLIP_REVISION}/model.safetensors`;
const COPY_CHUNK_BYTES = 4 * 1024 * 1024;
const HEADER_PROBE_BYTES = 128 * 1024;

export type UiClipModelPaths = {
  readonly visionOnnx: string;
  readonly visionData: string;
  readonly textOnnx: string;
  readonly textData: string;
  readonly vocabJson: string;
  readonly mergesTxt: string;
};

export function modelPathsOf(modelDir: string): UiClipModelPaths {
  const visionDir = join(modelDir, 'vision');
  const textDir = join(modelDir, 'text');
  return {
    visionOnnx: join(visionDir, 'uiclip-vision.onnx'),
    visionData: join(visionDir, 'uiclip-vision.onnx.data'),
    textOnnx: join(textDir, 'uiclip-text.onnx'),
    textData: join(textDir, 'uiclip-text.onnx.data'),
    vocabJson: join(textDir, 'vocab.json'),
    mergesTxt: join(textDir, 'merges.txt'),
  };
}

async function downloadFile(url: string, destination: string): Promise<void> {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed (${String(response.status)}) for ${url}`);
  }
  const tmpPath = `${destination}.download.tmp`;
  await Bun.write(tmpPath, response);
  renameReplacing(tmpPath, destination);
}

function readHeaderPrefix(path: string): SafetensorsHeader {
  const fd = openSync(path, 'r');
  try {
    const probe = new Uint8Array(HEADER_PROBE_BYTES);
    const bytesRead = readSync(fd, probe, 0, HEADER_PROBE_BYTES, 0);
    return parseSafetensorsHeader(probe.subarray(0, bytesRead));
  } finally {
    closeSync(fd);
  }
}

function copyRange(
  srcFd: number,
  dstFd: number,
  srcOffset: number,
  length: number
): void {
  const chunkSize = Math.min(COPY_CHUNK_BYTES, Math.max(1, length));
  const chunk = new Uint8Array(chunkSize);
  const chunks = Math.ceil(length / chunkSize);
  let copied = 0;
  for (let step = 0; step < chunks; step++) {
    const toRead = Math.min(chunkSize, length - copied);
    const actual = readSync(srcFd, chunk, 0, toRead, srcOffset + copied);
    if (actual <= 0) {
      throw new Error('Unexpected EOF while extracting safetensors slice');
    }
    writeSync(dstFd, chunk, 0, actual);
    copied += actual;
  }
}

function extractWeightFile(options: {
  readonly safetensorsPath: string;
  readonly header: SafetensorsHeader;
  readonly specs: readonly WeightSpec[];
  readonly dataPath: string;
  readonly dataLocation: string;
}): WeightLocationMap {
  const tmpData = `${options.dataPath}.extract.tmp`;
  const srcFd = openSync(options.safetensorsPath, 'r');
  const dstFd = openSync(tmpData, 'w');
  const map = new Map<
    string,
    { readonly shape: readonly number[]; readonly external: ExternalTensorRef }
  >();
  try {
    let dstOffset = 0;
    for (const spec of options.specs) {
      const meta = requireFloat32Tensor(options.header, spec.name, spec.shape);
      const length = meta.end - meta.start;
      copyRange(srcFd, dstFd, options.header.dataStart + meta.start, length);
      map.set(spec.name, {
        shape: spec.shape,
        external: { location: options.dataLocation, offset: dstOffset, length },
      });
      dstOffset += length;
    }
  } finally {
    closeSync(srcFd);
    closeSync(dstFd);
  }
  renameReplacing(tmpData, options.dataPath);
  return map;
}

async function compileMissingTowers(
  modelDir: string,
  paths: UiClipModelPaths,
  needVision: boolean,
  needText: boolean
): Promise<void> {
  const safetensorsPath = join(
    modelDir,
    `model-${UICLIP_REVISION.slice(0, 8)}.safetensors`
  );
  if (!existsSync(safetensorsPath)) {
    await downloadFile(UICLIP_WEIGHTS_URL, safetensorsPath);
  }
  try {
    const header = readHeaderPrefix(safetensorsPath);
    if (needVision) {
      const weights = extractWeightFile({
        safetensorsPath,
        header,
        specs: requiredVisionWeights(),
        dataPath: paths.visionData,
        dataLocation: 'uiclip-vision.onnx.data',
      });
      writeFileSync(paths.visionOnnx, buildClipVisionOnnx(weights));
    }
    if (needText) {
      const weights = extractWeightFile({
        safetensorsPath,
        header,
        specs: requiredTextWeights(),
        dataPath: paths.textData,
        dataLocation: 'uiclip-text.onnx.data',
      });
      writeFileSync(paths.textOnnx, buildClipTextOnnx(weights));
    }
  } finally {
    if (existsSync(safetensorsPath)) unlinkSync(safetensorsPath);
  }
}

async function ensureTokenizer(paths: UiClipModelPaths): Promise<void> {
  if (!existsSync(paths.vocabJson)) {
    await downloadFile(`${CLIP_TOKENIZER_BASE}/vocab.json`, paths.vocabJson);
  }
  if (!existsSync(paths.mergesTxt)) {
    await downloadFile(`${CLIP_TOKENIZER_BASE}/merges.txt`, paths.mergesTxt);
  }
}

export async function ensureUiClipModels(
  modelDir: string,
  options: { readonly visionOnly?: boolean } = {}
): Promise<UiClipModelPaths> {
  const paths = modelPathsOf(modelDir);
  mkdirSync(join(modelDir, 'vision'), { recursive: true });
  mkdirSync(join(modelDir, 'text'), { recursive: true });
  const needVision =
    !existsSync(paths.visionOnnx) || !existsSync(paths.visionData);
  const needText =
    !options.visionOnly &&
    (!existsSync(paths.textOnnx) || !existsSync(paths.textData));
  if (needVision || needText) {
    await compileMissingTowers(modelDir, paths, needVision, needText);
  }
  if (!options.visionOnly) await ensureTokenizer(paths);
  return paths;
}

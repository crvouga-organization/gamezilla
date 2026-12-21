// @io-wall-ok filesystem network
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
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
} from '../src/onnx-proto';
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

const MODEL_SHA256 = {
  source: 'cf8bcb4f3605ab11a64f9ed515ef96c65618071c67e4756921db66a7aebd1820',
  mergesTxt: 'f526393189112391ce6f9795d4695f704121ce452c3aad1f5335cc41337eba85',
  textOnnx: '0d55e52bc033231bf199ec81d7bdf3921d287800177a39358b93b2b326bb0b8c',
  textData: 'c5cb40a68ab3fbc68ba42d4e7785fd66b0582747aafbc22aa9cc73c2c06daa1e',
  vocabJson: '5047b556ce86ccaf6aa22b3ffccfc52d391ea4accdab9c2f2407da5b742d4363',
  visionOnnx:
    'c0ce50088ba6cc2008fcee300acd5d1bf93a21b8324bca2b0fa3afcd6a361cba',
  visionData:
    '19bf37d267cf8789fd0106b9c76591c4e0151715ac7408416b90715721e8546e',
} satisfies Record<keyof UiClipModelPaths | 'source', string>;

function checkBytes(path: string, material: keyof typeof MODEL_SHA256): void {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1)
    throw new Error('Invalid UI model file: ' + material);
  const hash = createHash('sha256');
  const fd = openSync(path, 'r');
  try {
    readChunks(fd, 0, stat.size, (chunk) => {
      hash.update(chunk);
    });
  } finally {
    closeSync(fd);
  }
  if (hash.digest('hex') !== MODEL_SHA256[material])
    throw new Error('UI model digest mismatch: ' + material);
}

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

async function downloadFile(
  url: string,
  destination: string,
  material: keyof typeof MODEL_SHA256
): Promise<void> {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed (${String(response.status)}) for ${url}`);
  }
  const dir = mkdtempSync(join(dirname(destination), '.download-'));
  const tmpPath = join(dir, 'bytes');
  try {
    // Bun.write(path, response) spins without writing for a body this large.
    const file = Bun.file(tmpPath).writer();
    for await (const chunk of response.body) {
      file.write(chunk);
      await file.flush();
    }
    await file.end();
    checkBytes(tmpPath, material);
    renameReplacing(tmpPath, destination);
  } finally {
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
    rmdirSync(dir);
  }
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

function readChunks(
  srcFd: number,
  start: number,
  length: number,
  consume: (bytes: Uint8Array) => void
): void {
  const bytes = new Uint8Array(Math.min(COPY_CHUNK_BYTES, length));
  const chunks = Math.ceil(length / COPY_CHUNK_BYTES);
  for (let index = 0; index < chunks; index++) {
    const offset = index * COPY_CHUNK_BYTES;
    const expected = Math.min(COPY_CHUNK_BYTES, length - offset);
    if (readSync(srcFd, bytes, 0, expected, start + offset) !== expected)
      throw new Error('Incomplete UI model read');
    consume(bytes.subarray(0, expected));
  }
}

function extractWeightFile(options: {
  readonly safetensorsPath: string;
  readonly header: SafetensorsHeader;
  readonly specs: readonly WeightSpec[];
  readonly dataPath: string;
  readonly dataLocation: string;
}): WeightLocationMap {
  const dir = mkdtempSync(join(dirname(options.dataPath), '.weights-'));
  const tmpData = join(dir, 'data');
  try {
    const map = extractTo(options, tmpData);
    renameReplacing(tmpData, options.dataPath);
    return map;
  } finally {
    if (existsSync(tmpData)) unlinkSync(tmpData);
    rmdirSync(dir);
  }
}

function extractTo(
  options: Parameters<typeof extractWeightFile>[0],
  tmpData: string
): WeightLocationMap {
  const srcFd = openSync(options.safetensorsPath, 'r');
  let dstFd: number | undefined;
  const map = new Map<
    string,
    { readonly shape: readonly number[]; readonly external: ExternalTensorRef }
  >();
  try {
    dstFd = openSync(tmpData, 'wx');
    let dstOffset = 0;
    for (const spec of options.specs) {
      const meta = requireFloat32Tensor(options.header, spec.name, spec.shape);
      const length = meta.end - meta.start;
      const output = dstFd;
      readChunks(
        srcFd,
        options.header.dataStart + meta.start,
        length,
        (chunk) => {
          if (writeSync(output, chunk) !== chunk.length)
            throw new Error('Incomplete UI model write');
        }
      );
      map.set(spec.name, {
        shape: spec.shape,
        external: { location: options.dataLocation, offset: dstOffset, length },
      });
      dstOffset += length;
    }
  } finally {
    closeSync(srcFd);
    if (dstFd !== undefined) closeSync(dstFd);
  }
  return map;
}

function writeGraph(path: string, bytes: Uint8Array): void {
  const dir = mkdtempSync(join(dirname(path), '.graph-'));
  const tmp = join(dir, 'graph');
  try {
    writeFileSync(tmp, bytes, { flag: 'wx' });
    renameReplacing(tmp, path);
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp);
    rmdirSync(dir);
  }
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
    await downloadFile(UICLIP_WEIGHTS_URL, safetensorsPath, 'source');
  } else {
    checkBytes(safetensorsPath, 'source');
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
      writeGraph(paths.visionOnnx, buildClipVisionOnnx(weights));
    }
    if (needText) {
      const weights = extractWeightFile({
        safetensorsPath,
        header,
        specs: requiredTextWeights(),
        dataPath: paths.textData,
        dataLocation: 'uiclip-text.onnx.data',
      });
      writeGraph(paths.textOnnx, buildClipTextOnnx(weights));
    }
  } finally {
    if (existsSync(safetensorsPath)) unlinkSync(safetensorsPath);
  }
}

async function ensureTokenizer(paths: UiClipModelPaths): Promise<void> {
  if (!existsSync(paths.vocabJson)) {
    await downloadFile(
      `${CLIP_TOKENIZER_BASE}/vocab.json`,
      paths.vocabJson,
      'vocabJson'
    );
  }
  if (!existsSync(paths.mergesTxt)) {
    await downloadFile(
      `${CLIP_TOKENIZER_BASE}/merges.txt`,
      paths.mergesTxt,
      'mergesTxt'
    );
  }
}

export async function ensureUiClipModels(
  modelDir: string,
  options: { readonly visionOnly?: boolean } = {}
): Promise<UiClipModelPaths> {
  const paths = modelPathsOf(modelDir);
  for (const dir of [
    modelDir,
    join(modelDir, 'vision'),
    join(modelDir, 'text'),
  ]) {
    mkdirSync(dir, { recursive: true });
    if (!lstatSync(dir).isDirectory())
      throw new Error('Invalid UI model directory');
  }
  const needVision =
    !existsSync(paths.visionOnnx) || !existsSync(paths.visionData);
  const needText =
    !options.visionOnly &&
    (!existsSync(paths.textOnnx) || !existsSync(paths.textData));
  if (needVision || needText) {
    await compileMissingTowers(modelDir, paths, needVision, needText);
  }
  checkBytes(paths.visionOnnx, 'visionOnnx');
  checkBytes(paths.visionData, 'visionData');
  if (!options.visionOnly) {
    await ensureTokenizer(paths);
    checkBytes(paths.textOnnx, 'textOnnx');
    checkBytes(paths.textData, 'textData');
    checkBytes(paths.vocabJson, 'vocabJson');
    checkBytes(paths.mergesTxt, 'mergesTxt');
  }
  return paths;
}

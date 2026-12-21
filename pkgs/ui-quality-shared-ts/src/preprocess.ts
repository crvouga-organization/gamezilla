import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { CropBox } from './types';

export type { CropBox };

export const UICLIP_IMAGE_SIZE = 224;

export const CLIP_IMAGE_MEAN = [0.48145466, 0.4578275, 0.40821073] as const;
export const CLIP_IMAGE_STD = [0.26862954, 0.26130258, 0.27577711] as const;

export type SlidingWindowPlan = {
  readonly resizedWidth: number;
  readonly resizedHeight: number;
  readonly crops: readonly CropBox[];
};

function axisOffsets(length: number, window: number, step: number): number[] {
  assert.positive(step, 'sliding window step must be positive');
  const maxOrigin = Math.max(0, length - window);
  const count = Math.floor(maxOrigin / step) + 1;
  const offsets: number[] = [];
  for (let i = 0; i < count; i++) offsets.push(i * step);
  return offsets;
}

function resizedDimensions(
  width: number,
  height: number,
  imageSize: number
): { readonly resizedWidth: number; readonly resizedHeight: number } {
  assert.positive(width, 'image width must be positive');
  assert.positive(height, 'image height must be positive');
  const aspectRatio = width / height;
  assert.positive(aspectRatio, 'image aspect ratio must be positive');
  if (aspectRatio > 1) {
    return {
      resizedWidth: Math.max(imageSize, Math.floor(aspectRatio * imageSize)),
      resizedHeight: imageSize,
    };
  }
  return {
    resizedWidth: imageSize,
    resizedHeight: Math.max(imageSize, Math.floor(imageSize / aspectRatio)),
  };
}

export function computeSlidingWindows(
  width: number,
  height: number,
  imageSize = UICLIP_IMAGE_SIZE
): SlidingWindowPlan {
  if (width <= 0 || height <= 0 || imageSize <= 0) {
    throw new RangeError('Image and target dimensions must be positive');
  }
  const { resizedWidth, resizedHeight } = resizedDimensions(
    width,
    height,
    imageSize
  );
  const squareSize = Math.min(resizedWidth, resizedHeight);
  const longer = Math.max(resizedWidth, resizedHeight);
  const numSteps = Math.floor((longer + squareSize - 1) / squareSize);
  const stepSize =
    numSteps > 1
      ? Math.max(1, Math.floor((longer - squareSize) / (numSteps - 1)))
      : squareSize;
  const tops = axisOffsets(
    resizedHeight,
    squareSize,
    resizedHeight > resizedWidth ? stepSize : squareSize
  );
  const lefts = axisOffsets(
    resizedWidth,
    squareSize,
    resizedWidth > resizedHeight ? stepSize : squareSize
  );
  const crops: CropBox[] = [];
  for (const top of tops) {
    for (const left of lefts) {
      crops.push({ left, top, width: squareSize, height: squareSize });
    }
  }
  return { resizedWidth, resizedHeight, crops };
}

function buildNormLut(mean: number, std: number): Float32Array {
  assert.positive(std, 'CLIP normalization std must be positive');
  const lut = new Float32Array(256);
  const inv255 = 1 / 255;
  for (let i = 0; i < 256; i++) {
    lut[i] = (i * inv255 - mean) / std;
  }
  return lut;
}

const LUT_R = buildNormLut(CLIP_IMAGE_MEAN[0], CLIP_IMAGE_STD[0]);
const LUT_G = buildNormLut(CLIP_IMAGE_MEAN[1], CLIP_IMAGE_STD[1]);
const LUT_B = buildNormLut(CLIP_IMAGE_MEAN[2], CLIP_IMAGE_STD[2]);

export function rgbBytesToClipChw(
  rgb: Uint8Array,
  width: number,
  height: number
): Float32Array {
  const pixels = width * height;
  if (rgb.byteLength < pixels * 3) {
    throw new RangeError('RGB buffer is smaller than width * height * 3');
  }
  const out = new Float32Array(pixels * 3);
  const gOffset = pixels;
  const bOffset = pixels * 2;
  for (let i = 0; i < pixels; i++) {
    const base = i * 3;
    out[i] = LUT_R[rgb[base] ?? 0] ?? 0;
    out[gOffset + i] = LUT_G[rgb[base + 1] ?? 0] ?? 0;
    out[bOffset + i] = LUT_B[rgb[base + 2] ?? 0] ?? 0;
  }
  return out;
}

export function extractClipChwCrop(
  resizedRgb: Uint8Array,
  resizedWidth: number,
  box: CropBox
): Float32Array {
  const pixels = box.width * box.height;
  const out = new Float32Array(pixels * 3);
  const rowStride = resizedWidth * 3;
  const gOffset = pixels;
  const bOffset = pixels * 2;
  let dst = 0;
  for (let y = 0; y < box.height; y++) {
    let src = (box.top + y) * rowStride + box.left * 3;
    for (let x = 0; x < box.width; x++) {
      out[dst] = LUT_R[resizedRgb[src] ?? 0] ?? 0;
      out[gOffset + dst] = LUT_G[resizedRgb[src + 1] ?? 0] ?? 0;
      out[bOffset + dst] = LUT_B[resizedRgb[src + 2] ?? 0] ?? 0;
      src += 3;
      dst += 1;
    }
  }
  return out;
}

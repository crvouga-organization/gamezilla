export const UICLIP_IMAGE_SIZE = 224;

export const CLIP_IMAGE_MEAN = [0.48145466, 0.4578275, 0.40821073] as const;
export const CLIP_IMAGE_STD = [0.26862954, 0.26130258, 0.27577711] as const;

export type CropBox = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

export type SlidingWindowPlan = {
  readonly resizedWidth: number;
  readonly resizedHeight: number;
  readonly crops: readonly CropBox[];
};

function axisOffsets(length: number, window: number, step: number): number[] {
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
  const aspectRatio = width / height;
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
  const inv255 = 1 / 255;
  const [meanR, meanG, meanB] = CLIP_IMAGE_MEAN;
  const [stdR, stdG, stdB] = CLIP_IMAGE_STD;
  const gOffset = pixels;
  const bOffset = pixels * 2;
  for (let i = 0; i < pixels; i++) {
    const base = i * 3;
    const r = rgb[base] ?? 0;
    const g = rgb[base + 1] ?? 0;
    const b = rgb[base + 2] ?? 0;
    out[i] = (r * inv255 - meanR) / stdR;
    out[gOffset + i] = (g * inv255 - meanG) / stdG;
    out[bOffset + i] = (b * inv255 - meanB) / stdB;
  }
  return out;
}

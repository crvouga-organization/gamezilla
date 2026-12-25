import { actorEntry } from '@platform/actor-shared/actor';
import { assert } from '@platform/assert-shared/singleton';
import { fitCanvasSize } from '@product/feedback-shared/annotation';
import { JPEG_QUALITIES } from '@product/feedback-shared/evidence';
import { type MediaJob, mediaContract } from './feedback-media';

async function readBytes(source: Blob) {
  const buffer = await source.arrayBuffer();
  assert.nonNegativeInteger(
    buffer.byteLength,
    'media buffer length must be non-negative'
  );
  assert.equals(
    buffer.byteLength,
    source.size,
    'media read must include the whole source'
  );
  return new Uint8Array(buffer);
}

function canEncode() {
  return (
    typeof createImageBitmap === 'function' &&
    typeof OffscreenCanvas === 'function' &&
    typeof OffscreenCanvas.prototype.convertToBlob === 'function'
  );
}

async function jpegWithin(
  canvas: OffscreenCanvas,
  maxBytes: number,
  signal: AbortSignal
) {
  for (const quality of JPEG_QUALITIES) {
    signal.throwIfAborted();
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    if (blob.type !== 'image/jpeg' || !blob.size || blob.size > maxBytes)
      continue;
    signal.throwIfAborted();
    return readBytes(blob);
  }
  return null;
}

function decode(encoded: string) {
  if (typeof Uint8Array.fromBase64 === 'function')
    return Uint8Array.fromBase64(encoded);
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export default actorEntry({
  ...mediaContract,
  transferOutput: (result) =>
    result instanceof Uint8Array ? [result.buffer] : [],
  create:
    () =>
    async (job, { signal }) => {
      if (job.kind === 'native') return decode(job.source);
      if (job.kind === 'read') return readBytes(job.source);
      return paint(job, signal);
    },
});

async function paint(
  job: Extract<MediaJob, { kind: 'png' | 'jpeg' }>,
  signal: AbortSignal
) {
  if (!canEncode()) return null;
  const bitmap = await createImageBitmap(job.source);
  try {
    signal.throwIfAborted();
    if (!bitmap.width || !bitmap.height) return null;
    const { width, height } =
      job.kind === 'jpeg'
        ? fitCanvasSize(bitmap.width, bitmap.height, job.maxDimension)
        : bitmap;
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) return null;
    if (job.kind === 'jpeg' && job.background) {
      context.fillStyle = job.background;
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(bitmap, 0, 0, width, height);
    return job.kind === 'jpeg'
      ? await jpegWithin(canvas, job.maxBytes, signal)
      : await canvas.convertToBlob({ type: 'image/png' });
  } finally {
    bitmap.close();
  }
}

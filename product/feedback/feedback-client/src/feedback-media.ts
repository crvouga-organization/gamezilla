import { openRemoteActor } from '@platform/actor-shared/actor';
import { MAX_ATTACHMENT_BYTES } from '@product/feedback-shared/attachments';
import {
  DEFAULT_MAX_DIMENSION,
  type EvidenceMediaPort,
} from '@product/feedback-shared/evidence';
import {
  MAX_IMAGE_SOURCE_BYTES,
  MAX_SCREENSHOT_BYTES,
  pictureType,
} from '@product/feedback-shared/screenshots';

const LARGE_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const LARGE_NATIVE_CHARS = 1024 * 1024;

export type MediaJob =
  | { kind: 'read'; source: Blob }
  | { kind: 'png'; source: Blob }
  | { kind: 'native'; source: string }
  | {
      kind: 'jpeg';
      source: Blob;
      background: string;
      maxBytes: number;
      maxDimension: number;
    };

type MediaResult = Uint8Array<ArrayBuffer> | Blob | null;

function positive(value: unknown, limit: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= limit
  );
}

function resizeOptions(job: object) {
  return (
    'background' in job &&
    typeof job.background === 'string' &&
    'maxBytes' in job &&
    positive(job.maxBytes, MAX_SCREENSHOT_BYTES) &&
    'maxDimension' in job &&
    positive(job.maxDimension, DEFAULT_MAX_DIMENSION)
  );
}

function isRecord(job: unknown): job is { kind: unknown; source: unknown } {
  return !!job && typeof job === 'object' && 'kind' in job && 'source' in job;
}

function input(job: unknown): job is MediaJob {
  if (!isRecord(job)) return false;
  if (job.kind === 'native')
    return (
      typeof job.source === 'string' &&
      positive(job.source.length, 4 * Math.ceil(MAX_SCREENSHOT_BYTES / 3))
    );
  if (!(job.source instanceof Blob)) return false;
  if (job.kind === 'read')
    return positive(job.source.size, MAX_ATTACHMENT_BYTES);
  if (!positive(job.source.size, MAX_IMAGE_SOURCE_BYTES)) return false;
  return job.kind === 'png' || (job.kind === 'jpeg' && resizeOptions(job));
}

export const mediaContract = {
  name: 'feedback-media',
  input,
  output: (result: unknown): result is MediaResult =>
    result === null ||
    (result instanceof Blob &&
      result.type === 'image/png' &&
      result.size > 0) ||
    (result instanceof Uint8Array &&
      result.buffer instanceof ArrayBuffer &&
      result.byteLength === result.buffer.byteLength &&
      positive(result.byteLength, MAX_ATTACHMENT_BYTES)),
};

async function processMedia(
  job: MediaJob,
  signal?: AbortSignal
): Promise<MediaResult> {
  if (signal?.aborted || !input(job)) return null;
  const actor = openRemoteActor(mediaContract);
  if (!actor) return null;
  try {
    const withoutFileMetadata =
      job.kind === 'native'
        ? job
        : {
            ...job,
            source: new Blob([job.source, ''], { type: job.source.type }),
          };
    const result = await actor.ask(
      withoutFileMetadata,
      signal ? { signal } : {}
    );
    return signal?.aborted ? null : result;
  } catch {
    return null;
  } finally {
    actor.stop();
  }
}

export const feedbackMedia: EvidenceMediaPort = {
  async read(source, signal) {
    if (source.size < LARGE_ATTACHMENT_BYTES) return null;
    const result = await processMedia({ kind: 'read', source }, signal);
    return result instanceof Uint8Array && result.byteLength === source.size
      ? result
      : null;
  },
  async decodeNative(source, signal) {
    if (source.length < LARGE_NATIVE_CHARS) return null;
    const result = await processMedia({ kind: 'native', source }, signal);
    return result instanceof Uint8Array &&
      result.byteLength <= MAX_SCREENSHOT_BYTES
      ? result
      : null;
  },
  async png(source) {
    const result = await processMedia({ kind: 'png', source });
    return result instanceof Blob ? result : null;
  },
  async jpeg(source, background, options) {
    const result = await processMedia(
      {
        kind: 'jpeg',
        source,
        background,
        maxBytes: options.maxBytes,
        maxDimension: options.maxDimension ?? DEFAULT_MAX_DIMENSION,
      },
      options.signal
    );
    return result instanceof Uint8Array &&
      result.byteLength <= options.maxBytes &&
      pictureType(result) === 'image/jpeg'
      ? { contentType: 'image/jpeg', bytes: result }
      : null;
  },
};

export async function readLargeAttachment(
  file: { size: number; blob?: () => Promise<Blob> },
  signal?: AbortSignal
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (
    !file.blob ||
    file.size < LARGE_ATTACHMENT_BYTES ||
    file.size > MAX_ATTACHMENT_BYTES ||
    signal?.aborted
  )
    return null;
  try {
    const source = await file.blob();
    return source.size === file.size
      ? await feedbackMedia.read(source, signal)
      : null;
  } catch {
    return null;
  }
}

import type {
  BlobChunkUpload,
  BlobTransport,
  BlobUploadStatus,
} from '@platform/sync-engine-results-shared/blob-wire';
import { BLOB_HEADERS } from '@platform/sync-engine-results-shared/blob-wire';

type BlobRequest = {
  readonly method: 'GET' | 'POST' | 'PUT';
  readonly path: string;
  readonly body?: string | Uint8Array;
  readonly headers?: Readonly<Record<string, string>>;
};

function isBlobUploadStatus(value: unknown): value is BlobUploadStatus {
  return (
    typeof value === 'object' &&
    value !== null &&
    'state' in value &&
    'received' in value &&
    (value.state === 'unknown' ||
      value.state === 'uploading' ||
      value.state === 'ready') &&
    Array.isArray(value.received) &&
    value.received.every((index) => typeof index === 'number')
  );
}

export function createBlobTransport(
  base: string,
  request: (request: BlobRequest) => Promise<unknown>
): BlobTransport {
  return {
    putChunk: async (chunk: BlobChunkUpload) => {
      await request({
        method: 'PUT',
        path: `${base}/${chunk.id}/chunks/${String(chunk.index)}`,
        body: chunk.bytes,
        headers: {
          'Content-Type': 'application/octet-stream',
          [BLOB_HEADERS.size]: String(chunk.declaration.size),
          [BLOB_HEADERS.contentType]: chunk.declaration.contentType,
          [BLOB_HEADERS.sha256]: chunk.declaration.sha256,
          [BLOB_HEADERS.chunkSha256]: chunk.sha256,
        },
      });
    },
    status: async (id) => {
      const status = await request({ method: 'GET', path: `${base}/${id}` });
      if (!isBlobUploadStatus(status))
        throw new Error(`${base}/${id} returned a malformed upload status`);
      return status;
    },
    complete: async (id) => {
      await request({ method: 'POST', path: `${base}/${id}/complete` });
    },
  };
}

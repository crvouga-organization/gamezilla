import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { assert } from '@platform/assert-shared/singleton';
import { createFetchRequestHandler } from '@platform/object-store-s3-shared/fetch-request-handler';
import type { S3ObjectStoreConfig } from '@platform/object-store-s3-shared/s3-config';
import { installS3DomParser } from '@platform/object-store-s3-shared/s3-dom-parser';
import { ObjectStoreWithPrefix } from '@platform/object-store-shared/impl-with-prefix';
import type {
  ObjectStore,
  StoredObject,
} from '@platform/object-store-shared/interface';
import { assertRemoteObjectKey } from '@platform/object-store-shared/namespace-guard';
import { normalizeObjectStoreRootPrefix } from '@platform/object-store-shared/prefixes';
import { listS3Keys } from './list-keys';

const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

function s3HttpStatus(err: unknown): number | undefined {
  if (err === null || typeof err !== 'object' || !('$metadata' in err)) {
    return undefined;
  }
  const meta = err.$metadata;
  if (
    meta === null ||
    typeof meta !== 'object' ||
    !('httpStatusCode' in meta)
  ) {
    return undefined;
  }
  return typeof meta.httpStatusCode === 'number'
    ? meta.httpStatusCode
    : undefined;
}

function isS3NotFound(err: unknown): boolean {
  if (err === null || typeof err !== 'object') return false;
  if ('name' in err && err.name === 'NotFound') return true;
  return s3HttpStatus(err) === 404;
}

function isS3AccessDenied(err: unknown): boolean {
  if (err === null || typeof err !== 'object') return false;
  if (
    'name' in err &&
    (err.name === 'AccessDenied' || err.name === 'Forbidden')
  ) {
    return true;
  }
  if ('Code' in err && err.Code === 'AccessDenied') return true;
  return s3HttpStatus(err) === 403;
}

async function readTransformableBody(body: {
  transformToByteArray: () => Promise<Uint8Array | ArrayBuffer>;
}): Promise<Uint8Array> {
  const bytes = await body.transformToByteArray();
  if (bytes instanceof Uint8Array) return bytes;
  assert.nonNegativeInteger(
    bytes.byteLength,
    's3 transformable byte length must be non-negative'
  );
  return new Uint8Array(bytes, 0, bytes.byteLength);
}

function isTransformableBody(
  body: unknown
): body is { transformToByteArray: () => Promise<Uint8Array | ArrayBuffer> } {
  return (
    typeof body === 'object' &&
    body !== null &&
    'transformToByteArray' in body &&
    typeof body.transformToByteArray === 'function'
  );
}

async function bodyToBytes(body: unknown): Promise<Uint8Array> {
  if (body === null || body === undefined) {
    return new Uint8Array();
  }
  if (isTransformableBody(body)) {
    return readTransformableBody(body);
  }
  if (body instanceof ReadableStream) {
    return readStreamBytes(body);
  }
  if (body instanceof Uint8Array) {
    return body;
  }
  if (body instanceof ArrayBuffer) {
    assert.nonNegativeInteger(
      body.byteLength,
      's3 array buffer length must be non-negative'
    );
    return new Uint8Array(body, 0, body.byteLength);
  }
  throw new Error('ObjectStoreImplS3: unsupported S3 response body type');
}

async function readStreamBytes(
  stream: ReadableStream<Uint8Array>
): Promise<Uint8Array> {
  const buffer = await new Response(stream).arrayBuffer();
  assert.nonNegativeInteger(
    buffer.byteLength,
    's3 stream byte length must be non-negative'
  );
  return new Uint8Array(buffer, 0, buffer.byteLength);
}

function bytesStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  const copy = bytes.slice();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(copy);
      controller.close();
    },
  });
}

class ObjectStoreImplS3 implements ObjectStore {
  private readonly pointers: ReadonlySet<string> | undefined;
  private readonly client: S3Client;
  private readonly namespace: string;

  constructor(
    private readonly bucket: string,
    config: S3ObjectStoreConfig
  ) {
    assert.nonEmptyString(bucket, 's3 object store requires bucket name');
    assert.defined(config.http, 's3 object store requires http client');
    installS3DomParser();
    this.namespace = normalizeObjectStoreRootPrefix(config.rootPrefix);
    this.pointers =
      config.publication &&
      new Set(config.publication.pointers.map((key) => this.namespace + key));
    this.client = new S3Client({
      requestHandler: createFetchRequestHandler(config.http),
      maxAttempts: config.maxAttempts ?? 1,
      region: config.region,
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      disableS3ExpressSessionAuth: true,
    });
  }

  private guardKey(key: string): void {
    assertRemoteObjectKey(key, this.namespace);
  }

  async get(key: string): Promise<StoredObject | null> {
    this.guardKey(key);
    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key })
      );
      const bytes = await bodyToBytes(response.Body);
      const contentType =
        typeof response.ContentType === 'string' &&
        response.ContentType.length > 0
          ? response.ContentType
          : DEFAULT_CONTENT_TYPE;
      const size =
        typeof response.ContentLength === 'number'
          ? response.ContentLength
          : bytes.byteLength;
      return {
        ...(response.ETag ? { etag: response.ETag } : {}),
        body: bytesStream(bytes),
        contentType,
        size,
      };
    } catch (err: unknown) {
      if (isS3NotFound(err)) return null;
      throw err;
    }
  }

  async put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    expected?: string | null
  ): Promise<void> {
    this.guardKey(key);
    const condition = this.writeCondition(key, expected);
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: bytes,
          ContentType: contentType,
          ...condition,
        })
      );
    } catch (error) {
      if (s3HttpStatus(error) !== 412) throw error;
      const stored = await this.get(key);
      if (!stored) throw error;
      const current = await new Response(stored.body).bytes();
      if (
        stored.contentType !== contentType ||
        current.length !== bytes.length ||
        !current.every((byte, index) => byte === bytes[index])
      )
        throw new Error(
          expected
            ? 'Object changed before publication (If-Match)'
            : 'Object already exists (If-None-Match)'
        );
    }
  }

  private writeCondition(key: string, expected: string | null | undefined) {
    if (expected !== undefined && expected !== null) {
      if (
        !expected ||
        !/^"[^"\r\n]+"$/.test(expected) ||
        (this.pointers && !this.pointers.has(key))
      )
        throw new Error('Cannot replace immutable object');
      return { IfMatch: expected };
    }
    return expected === null || this.pointers ? { IfNoneMatch: '*' } : {};
  }

  private requireDeletable(key: string) {
    this.guardKey(key);
    if (this.pointers)
      throw new Error('Publication store cannot delete objects');
  }

  async head(key: string): Promise<boolean> {
    this.guardKey(key);
    try {
      await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key })
      );
      return true;
    } catch (err: unknown) {
      if (isS3NotFound(err)) return false;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    this.requireDeletable(key);
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: key })
      );
    } catch (err: unknown) {
      if (isS3NotFound(err)) return;
      if (isS3AccessDenied(err) && (await this.isAbsent(key))) return;
      throw err;
    }
  }

  private async isAbsent(key: string): Promise<boolean> {
    const probe = await this.head(key).then(
      (exists) => ({ exists }),
      (cause: unknown) => ({ cause })
    );
    return 'exists' in probe && !probe.exists;
  }

  async deleteMany(keys: readonly string[]): Promise<void> {
    for (const key of keys) this.requireDeletable(key);
    for (let offset = 0; offset < keys.length; offset += 8_000) {
      const batches = Array.from(
        { length: Math.min(8, Math.ceil((keys.length - offset) / 1_000)) },
        (_, n) => keys.slice(offset + n * 1_000, offset + (n + 1) * 1_000)
      );
      const results = await Promise.allSettled(
        batches.map((batch) => this.deleteBatch(batch))
      );
      for (const result of results)
        if (result.status === 'rejected') throw result.reason;
    }
  }

  private async deleteBatch(keys: readonly string[]): Promise<void> {
    const response = await this.client.send(
      new DeleteObjectsCommand({
        Bucket: this.bucket,
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
      })
    );
    if ((response.Errors?.length ?? 0) > 0)
      throw new Error(
        `ObjectStoreImplS3: bulk delete failed: ${JSON.stringify(response.Errors)}`
      );
  }

  async getUri(_key: string): Promise<string | null> {
    return null;
  }

  async listKeys(prefix = ''): Promise<readonly string[]> {
    const listPrefix = prefix.length > 0 ? prefix : this.namespace;
    if (
      !listPrefix.startsWith(this.namespace) &&
      listPrefix !== this.namespace
    ) {
      throw new Error(
        `ObjectStoreImplS3: listKeys prefix must start with "${this.namespace}": ${listPrefix}`
      );
    }
    return listS3Keys(this.client, this.bucket, listPrefix);
  }

  withPrefix(_prefix: string): ObjectStore {
    throw new Error(
      'S3 transport does not support withPrefix; call withPrefix on createS3ObjectStore() result'
    );
  }
}

export function createS3ObjectStore(config: S3ObjectStoreConfig): ObjectStore {
  const rootPrefix = normalizeObjectStoreRootPrefix(config.rootPrefix);
  return new ObjectStoreWithPrefix(
    new ObjectStoreImplS3(config.bucket, config),
    rootPrefix
  );
}

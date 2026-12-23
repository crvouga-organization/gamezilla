import { expect, test } from 'bun:test';
import {
  base64ToBytes,
  bytesToBase64,
  createSha256Stream,
  createTreeDigest,
  sha256BytesHex,
  treeDigestHex,
  treeDigestOfBytes,
} from '@platform/sync-engine-results-shared/blob-bytes';
import {
  blobField,
  collectBlobRefs,
  isBlobRef,
} from '@platform/sync-engine-results-shared/blob-ref';
import {
  BLOB_CHUNK_BYTES,
  chunkCountOf,
  chunkLengthOf,
  MAX_BLOB_BYTES,
  MAX_BLOB_CHUNKS,
} from '@platform/sync-engine-results-shared/blob-wire';

const ref = {
  id: 'blob-1',
  size: 10,
  contentType: 'text/csv',
  sha256: 'a'.repeat(64),
};

const check = blobField({ maxBytes: 100, contentTypes: ['text/csv'] });

test('chunk lengths cover the exact upload size without a trailing empty chunk', () => {
  const full = BLOB_CHUNK_BYTES;
  for (const lengths of [
    [],
    [1],
    [full - 1],
    [full],
    [full, 1],
    [full, full],
    [full, full, 17],
  ]) {
    const size = lengths.reduce((total, length) => total + length, 0);
    const count = chunkCountOf(size);
    expect(count).toBe(lengths.length);
    expect(
      Array.from({ length: count }, (_, index) => chunkLengthOf(size, index))
    ).toEqual(lengths);
  }
});

test('the last chunk of a maximum upload keeps its full width across the 2 GiB boundary', () => {
  expect(chunkCountOf(MAX_BLOB_BYTES)).toBe(MAX_BLOB_CHUNKS);
  const last = MAX_BLOB_CHUNKS - 1;
  expect(chunkLengthOf(MAX_BLOB_BYTES, last)).toBe(BLOB_CHUNK_BYTES);
  expect(chunkCountOf(MAX_BLOB_BYTES - 1)).toBe(MAX_BLOB_CHUNKS);
  expect(chunkLengthOf(MAX_BLOB_BYTES - 1, last)).toBe(BLOB_CHUNK_BYTES - 1);
});

function messages(value: unknown): string[] {
  const issues: string[] = [];
  check(value, { addIssue: (issue) => issues.push(issue.message) });
  return issues;
}

test('a reference inside its bounds raises no issue', () => {
  expect(messages(ref)).toEqual([]);
});

test('size and type bounds report their deterministic codes', () => {
  expect(messages({ ...ref, size: 101 })).toEqual(['blob_too_large']);
  expect(messages({ ...ref, contentType: 'image/png' })).toEqual(['blob_type']);
});

test('malformed references raise a plain issue', () => {
  expect(messages({ ...ref, sha256: 'xyz' })).toEqual([
    'The file reference is not valid.',
  ]);
  expect(messages('nope')).toEqual(['The file reference is not valid.']);
});

test('unknown fields and malformed hashes are not references', () => {
  expect(isBlobRef({ ...ref, extra: 1 })).toBe(false);
  expect(isBlobRef({ ...ref, sha256: 'xyz' })).toBe(false);
  expect(isBlobRef(ref)).toBe(true);
});

test('references are found anywhere in the arguments and listed once', () => {
  expect(
    collectBlobRefs({
      a: ref,
      nested: [{ b: ref }, { c: { ...ref, id: 'x' } }],
    })
  ).toEqual([ref, { ...ref, id: 'x' }]);
  expect(collectBlobRefs({ label: 'none' })).toEqual([]);
});

test('base64 and incremental hashing round trip arbitrary bytes', () => {
  const bytes = new Uint8Array(70_000).map((_, index) => index % 256);
  expect([...base64ToBytes(bytesToBase64(bytes))]).toEqual([...bytes]);
  const stream = createSha256Stream();
  stream.update(bytes.subarray(0, 30_000));
  stream.update(bytes.subarray(30_000));
  expect(stream.hex()).toBe(sha256BytesHex(bytes));
});

test('the tree digest hashes the ordered chunk digests together with the size', () => {
  const first = new Uint8Array(BLOB_CHUNK_BYTES).fill(1);
  const second = new Uint8Array(100).fill(2);
  const whole = new Uint8Array(first.byteLength + second.byteLength);
  whole.set(first);
  whole.set(second, first.byteLength);
  const tree = createTreeDigest();
  tree.addChunk(first);
  tree.addChunk(second);
  const expected = treeDigestHex(
    [sha256BytesHex(first), sha256BytesHex(second)],
    whole.byteLength
  );
  expect(tree.hex(whole.byteLength)).toBe(expected);
  expect(treeDigestOfBytes(whole)).toBe(expected);
  expect(expected).not.toBe(sha256BytesHex(whole));
});

test('the tree digest changes with any chunk, the chunk order and the size', () => {
  const a = sha256BytesHex(new Uint8Array([1]));
  const b = sha256BytesHex(new Uint8Array([2]));
  const base = treeDigestHex([a, b], 10);
  expect(treeDigestHex([b, a], 10)).not.toBe(base);
  expect(treeDigestHex([a, a], 10)).not.toBe(base);
  expect(treeDigestHex([a, b], 11)).not.toBe(base);
  expect(treeDigestHex([a], 10)).not.toBe(base);
});

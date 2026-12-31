import { expect, test } from 'bun:test';
import { createS3ObjectStore } from '@platform/object-store-s3-server/impl-s3';

// regression: s3-ignores-injected-http
// regression: s3-bulk-delete-browser-request-order
test('bulk delete uses at most 1,000 keys per request and refuses namespace escapes before deleting', async () => {
  const requests: string[] = [];
  const store = createS3ObjectStore({
    bucket: 'reports',
    endpoint: 'https://s3.test',
    region: 'auto',
    rootPrefix: 'reports',
    accessKeyId: 'key',
    secretAccessKey: 'secret',
    http: {
      async fetch(_input, init) {
        requests.push(String(init?.body));
        return new Response(
          '<DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"/>'
        );
      },
    },
  });
  await store.deleteMany(Array.from({ length: 1_001 }, (_, n) => `old/${n}`));
  expect(requests).toHaveLength(2);
  const batches = requests
    .map((body) =>
      [...body.matchAll(/<Key>([^<]*)<\/Key>/g)].map((match) => match[1])
    )
    .sort((left, right) => right.length - left.length);
  expect(batches[0]).toEqual(
    Array.from({ length: 1_000 }, (_, n) => `reports/old/${n}`)
  );
  expect(batches[1]).toEqual(['reports/old/1000']);
  expect(() => store.deleteMany(['valid', '../escape'])).toThrow();
  expect(requests).toHaveLength(2);
});

test('bulk delete propagates partial failures from a successful HTTP response', async () => {
  const store = createS3ObjectStore({
    bucket: 'reports',
    endpoint: 'https://s3.test',
    region: 'auto',
    rootPrefix: 'reports',
    accessKeyId: 'key',
    secretAccessKey: 'secret',
    http: {
      async fetch() {
        return new Response(
          '<DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Error><Key>reports/old</Key><Code>AccessDenied</Code></Error></DeleteResult>'
        );
      },
    },
  });
  await expect(store.deleteMany(['old'])).rejects.toThrow('bulk delete failed');
});

test('publication keys are create-only at S3 and pointer replacement requires the original entity tag', async () => {
  const requests: Headers[] = [];
  const store = createS3ObjectStore({
    bucket: 'release',
    endpoint: 'https://s3.test',
    region: 'auto',
    rootPrefix: 'prod',
    accessKeyId: 'key',
    secretAccessKey: 'secret',
    publication: { pointers: ['updates/current.json'] },
    http: {
      async fetch(_input, init) {
        requests.push(new Headers(init?.headers));
        return new Response(null, { status: 200 });
      },
    },
  }).withPrefix('updates');
  const data = new Uint8Array([1]);
  await store.put('version.zip', data, 'application/zip');
  await store.put('current.json', data, 'application/json', '"etag"');
  expect(
    requests.map((h) => [h.get('if-none-match'), h.get('if-match')])
  ).toEqual([
    ['*', null],
    [null, '"etag"'],
  ]);
  await expect(
    store.put('version.zip', data, 'application/zip', '"etag"')
  ).rejects.toThrow('immutable');
  await expect(
    store.put('current.json', data, 'application/json', '*')
  ).rejects.toThrow('immutable');
  await expect(store.delete('version.zip')).rejects.toThrow('cannot delete');
  await expect(store.deleteMany(['version.zip'])).rejects.toThrow(
    'cannot delete'
  );
  expect(requests).toHaveLength(2);
});

test('read the unencoded representation and use only its strong validator for pointer writes', async () => {
  const store = createS3ObjectStore({
    bucket: 'release',
    endpoint: 'https://s3.test',
    region: 'auto',
    rootPrefix: 'prod',
    accessKeyId: 'key',
    secretAccessKey: 'secret',
    publication: { pointers: ['current.json'] },
    http: {
      async fetch(_input, init) {
        const headers = new Headers(init?.headers);
        if (init?.method === 'GET')
          return new Response('{}', {
            headers: {
              etag:
                headers.get('accept-encoding') === 'identity'
                  ? '"v1"'
                  : 'W/"v1"',
            },
          });
        expect(headers.get('if-match')).toBe('"v1"');
        return new Response(null, { status: 200 });
      },
    },
  });
  const old = await store.get('current.json');
  expect(old?.etag).toBe('"v1"');
  const put = (tag: string | undefined) =>
    store.put('current.json', new Uint8Array([1]), 'application/json', tag);
  await put(old?.etag);
  await expect(put('W/"v1"')).rejects.toThrow();
  await expect(put('"v2", "v1"')).rejects.toThrow();
});

import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { publicContent } from '../src/public-content';

const request = (path: string, method = 'GET') =>
  new Request('https://site.test' + path, { method });
test('serve only the published formats, isolate failure and never expose other keys', async () => {
  const store = new ObjectStoreImplInMemory();
  const open = async () => store;
  await store.put(
    'voice/index.json',
    new TextEncoder().encode('[]'),
    'text/html'
  );
  const index = await publicContent(request('/voice/index.json'), open);
  expect(index.headers.get('Access-Control-Allow-Origin')).toBe('*');
  expect(index.headers.get('Content-Type')).toBe('application/json');
  expect(index.headers.get('Cache-Control')).not.toContain('immutable');
  expect(await index.json()).toEqual([]);
  const key = 'answers/' + 'a'.repeat(32) + '.json';
  await store.put(key, new TextEncoder().encode('{}'), 'application/json');
  const head = await publicContent(request('/' + key, 'HEAD'), open);
  expect(head.headers.get('Cache-Control')).toContain('immutable');
  expect(head.headers.get('Content-Length')).toBe('2');
  expect(head.body).toBeNull();
  expect((await publicContent(request('/' + key, 'PUT'), open)).status).toBe(
    405
  );
  for (const path of [
    '/voice/secret',
    '/answers/other.json',
    '/voice/%2findex.json',
    '/private/index.json',
    '/voice/../secret',
  ])
    expect((await publicContent(request(path), async () => null)).status).toBe(
      404
    );
  store.armFault(new Error('offline'));
  expect((await publicContent(request('/voice/index.json'), open)).status).toBe(
    503
  );
});

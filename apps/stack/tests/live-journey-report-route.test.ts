import { expect, test } from 'bun:test';
import type { AppWorkerEnv } from '@apps/stack/worker';
import worker from '@apps/stack/worker';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { serveLiveJourneyReport } from '../src/live-journey-report-route';

const RUN = 'run-123456-1-abcdef012345';
const request = (path: string, init?: RequestInit) =>
  new Request(`https://site.test${path}`, init);

async function seededReportStore(): Promise<ObjectStoreImplInMemory> {
  const store = new ObjectStoreImplInMemory();
  await store.put(
    `${RUN}/report.html`,
    new TextEncoder().encode('<!doctype html><h1>Report</h1>'),
    'text/html; charset=utf-8'
  );
  await store.put(
    `${RUN}/subscribe-a1b2c3d4.mp4`,
    new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    'video/mp4'
  );
  await store.put(
    `${RUN}/subscribe-a1b2c3d4.gif`,
    new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
    'image/gif'
  );
  return store;
}

test('serves HTML, GIF, and HEAD report assets with strict security headers', async () => {
  const store = await seededReportStore();
  const open = async () => store;

  const html = await serveLiveJourneyReport(
    request(`/reports/live-journeys/${RUN}/report.html`),
    open
  );
  expect(html.status).toBe(200);
  expect(html.headers.get('content-type')).toBe('text/html; charset=utf-8');
  expect(html.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  expect(html.headers.get('content-security-policy')).toContain(
    "default-src 'none'"
  );
  expect(html.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
  expect(await html.text()).toContain('Report');

  const gif = await serveLiveJourneyReport(
    request(`/reports/live-journeys/${RUN}/subscribe-a1b2c3d4.gif`),
    open
  );
  expect(gif.status).toBe(200);
  expect(gif.headers.get('content-type')).toBe('image/gif');
  expect(gif.headers.get('cross-origin-resource-policy')).toBe('cross-origin');

  const head = await serveLiveJourneyReport(
    request(`/reports/live-journeys/${RUN}/subscribe-a1b2c3d4.mp4`, {
      method: 'HEAD',
    }),
    open
  );
  expect(head.status).toBe(200);
  expect(head.headers.get('content-length')).toBe('10');
  expect(head.headers.get('accept-ranges')).toBe('bytes');
  expect(head.body).toBeNull();
});

test('serves MP4 byte ranges with 206 Partial Content and rejects out-of-bounds with 416', async () => {
  const store = await seededReportStore();
  const open = async () => store;
  const mp4Path = `/reports/live-journeys/${RUN}/subscribe-a1b2c3d4.mp4`;

  const partial = await serveLiveJourneyReport(
    request(mp4Path, { headers: { Range: 'bytes=2-5' } }),
    open
  );
  expect(partial.status).toBe(206);
  expect(partial.headers.get('content-range')).toBe('bytes 2-5/10');
  expect(partial.headers.get('content-length')).toBe('4');
  expect(new Uint8Array(await partial.arrayBuffer())).toEqual(
    new Uint8Array([2, 3, 4, 5])
  );

  const suffix = await serveLiveJourneyReport(
    request(mp4Path, { headers: { Range: 'bytes=-3' } }),
    open
  );
  expect(suffix.status).toBe(206);
  expect(suffix.headers.get('content-range')).toBe('bytes 7-9/10');
  expect(new Uint8Array(await suffix.arrayBuffer())).toEqual(
    new Uint8Array([7, 8, 9])
  );

  const invalidRange = await serveLiveJourneyReport(
    request(mp4Path, { headers: { Range: 'bytes=50-99' } }),
    open
  );
  expect(invalidRange.status).toBe(416);
  expect(invalidRange.headers.get('content-range')).toBe('bytes */10');
});

test('rejects disallowed paths, traversal, write methods, and surfaces 503 on store outage', async () => {
  const store = new ObjectStoreImplInMemory();
  const open = async () => store;
  for (const path of [
    `/reports/live-journeys/${RUN}/script.js`,
    `/reports/live-journeys/${RUN}/../secret.json`,
    `/reports/live-journeys/${RUN}/nested/report.html`,
    '/reports/live-journeys/short/report.html',
    `/reports/live-journeys/UPPERCASE123/report.html`,
    `/reports/live-journeys/${RUN}/missing.html`,
  ]) {
    expect((await serveLiveJourneyReport(request(path), open)).status).toBe(
      404
    );
  }

  const put = await serveLiveJourneyReport(
    request(`/reports/live-journeys/${RUN}/report.html`, { method: 'PUT' }),
    open
  );
  expect(put.status).toBe(405);
  expect(put.headers.get('allow')).toBe('GET, HEAD');

  store.armFault(new Error('r2 down'));
  const outage = await serveLiveJourneyReport(
    request(`/reports/live-journeys/${RUN}/report.html`),
    open
  );
  expect(outage.status).toBe(503);
});

test('Worker dispatches /reports/live-journeys/ without falling through to SPA assets', async () => {
  const env: AppWorkerEnv = {
    ASSETS: {
      fetch: async () => {
        throw new Error('report route reached SPA assets');
      },
    },
  };
  const response = await worker.fetch(
    request('/reports/live-journeys/bad/file.js'),
    env,
    {
      waitUntil: () => undefined,
      passThroughOnException: () => undefined,
    }
  );
  expect(response.status).toBe(404);
  expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
});

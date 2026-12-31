import { afterEach, expect, test } from 'bun:test';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { measureApiRequests } from '@platform/observability-client/experience-requests';
import {
  createExperienceRecorder,
  installExperience,
} from '@platform/observability-shared/experience-metrics';

const API = 'https://api.example';
const releases: (() => void)[] = [];
afterEach(() => {
  for (const release of releases.splice(0)) release();
});

function recorded(): string[] {
  const outcomes: string[] = [];
  releases.push(
    installExperience(
      createExperienceRecorder({
        os: 'desktop',
        now: () => 0,
        metric: (_value, dimensions) => {
          outcomes.push(dimensions['app.outcome'] ?? '');
          return true;
        },
      })
    )
  );
  return outcomes;
}

function answering(status: number) {
  return () => Promise.resolve(new Response(null, { status }));
}

test('answers and server failures from the app count; others do not', async () => {
  const outcomes = recorded();
  const online = { apiOrigin: API, online: () => true };
  await measureApiRequests(answering(204), online)(`${API}/api/query`);
  await measureApiRequests(answering(403), online)('/api/mutations');
  await measureApiRequests(answering(502), online)(`${API}/api/query`);
  await measureApiRequests(answering(500), online)('https://cdn.other/a.mp3');
  await measureApiRequests(answering(500), online)(`${API}/voice/a.mp3`);
  await measureApiRequests(
    answering(500),
    online
  )(`${API}/api/observability/v1/metrics`);
  expect(outcomes).toEqual(['good', 'good', 'bad']);
});

test('a request that never reached the app counts only while online', async () => {
  const outcomes = recorded();
  let online = true;
  const failing = measureApiRequests(
    () => Promise.reject(new HttpNetworkError('unreachable')),
    { apiOrigin: API, online: () => online }
  );
  await expect(failing(`${API}/api/query`)).rejects.toThrow('unreachable');
  online = false;
  await expect(failing(`${API}/api/query`)).rejects.toThrow('unreachable');
  const aborted = new AbortController();
  aborted.abort();
  online = true;
  await expect(
    failing(`${API}/api/query`, { signal: aborted.signal })
  ).rejects.toThrow('unreachable');
  expect(outcomes).toEqual(['bad']);
});

test('only the effective signal can exclude a network failure', async () => {
  const outcomes = recorded();
  const failing = measureApiRequests(
    () => Promise.reject(new HttpNetworkError('unreachable')),
    { apiOrigin: API, online: () => true }
  );
  const controller = new AbortController();
  controller.abort();
  const request = new Request(`${API}/api/query`, {
    signal: controller.signal,
  });
  await expect(failing(request)).rejects.toThrow('unreachable');
  expect(outcomes).toEqual([]);
  await expect(
    failing(request, { signal: new AbortController().signal })
  ).rejects.toThrow('unreachable');
  await expect(failing(request, { signal: null })).rejects.toThrow(
    'unreachable'
  );
  expect(outcomes).toEqual(['bad', 'bad']);
});

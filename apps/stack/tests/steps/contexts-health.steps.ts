// @io-wall-ok random

import { expect } from 'bun:test';
import { crossOriginFetch } from '@apps/stack/cross-origin-fetch';
import { ANON_ID_HEADER } from '@product/auth-shared/session-middleware';
import { syncProtocolHeaders } from '@product/test-world-harness/app-build';
import { Then } from './define';
import type { LiveWorld } from './live-world';
import {
  postSyncQueries,
  type SyncQueryItem,
  signInMonitorSession,
} from './monitor-session';

async function expectUnauthenticatedObservatoryRejection(
  w: LiveWorld,
  path: string,
  body?: Readonly<Record<string, unknown>>
): Promise<void> {
  const fetchFn = crossOriginFetch(w.http, w.origins.web);
  const response = await fetchFn(`${w.origins.api}${path}`, {
    method: 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  await response.body?.cancel();
  expect(
    response.status,
    `POST ${path} without auth returned ${String(response.status)}`
  ).toBe(401);
}

Then(
  'a signed-in person can load their friends list and friend requests',
  async (w) => {
    const session = await signInMonitorSession(w);
    const items: readonly SyncQueryItem[] = [
      { name: 'friendships' },
      { name: 'friendRequests' },
      { name: 'userBlocks' },
    ];
    const results = await postSyncQueries(w, session, items);
    for (const [index, result] of results.entries()) {
      expect(
        result['status'],
        `query ${items[index]?.name ?? String(index)} status`
      ).toBe('ok');
    }
  }
);

Then(
  'a signed-in person can load their profile and privacy status',
  async (w) => {
    const session = await signInMonitorSession(w);
    const items: readonly SyncQueryItem[] = [
      { name: 'ownProfile' },
      { name: 'ownPrivacySettings' },
      { name: 'ownAccountPrivacy' },
    ];
    const results = await postSyncQueries(w, session, items);
    for (const [index, result] of results.entries()) {
      expect(
        result['status'],
        `query ${items[index]?.name ?? String(index)} status`
      ).toBe('ok');
    }
  }
);

Then(
  'the User Observatory turns away people who are not signed in or lack permission',
  async (w) => {
    await expectUnauthenticatedObservatoryRejection(
      w,
      '/api/observatory-live/heartbeat',
      { place: 'spaces', activity: 'browsing', game: null }
    );
    await expectUnauthenticatedObservatoryRejection(
      w,
      '/api/observatory-live/frame',
      { html: '', capturedAtMs: 0 }
    );
    await expectUnauthenticatedObservatoryRejection(
      w,
      '/api/observatory-live/end'
    );
    const session = await signInMonitorSession(w);
    const results = await postSyncQueries(w, session, [
      { name: 'observatory.onlineNow', params: { filter: 'all' } },
    ]);
    expect(results[0]?.['status']).toBe('denied');
  }
);

Then(
  'the Synthetic Population turns away people who are not signed in or lack permission',
  async (w) => {
    const fetchFn = crossOriginFetch(w.http, w.origins.web);
    const anonResponse = await fetchFn(`${w.origins.api}/api/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...syncProtocolHeaders(),
        [ANON_ID_HEADER]: crypto.randomUUID(),
      },
      body: JSON.stringify({
        queries: [{ name: 'syntheticPopulation.overview', params: {} }],
      }),
    });
    await anonResponse.body?.cancel();
    expect(anonResponse.status).toBe(401);
    const session = await signInMonitorSession(w);
    const results = await postSyncQueries(w, session, [
      { name: 'syntheticPopulation.overview', params: {} },
    ]);
    expect(results[0]?.['status']).toBe('denied');
  }
);

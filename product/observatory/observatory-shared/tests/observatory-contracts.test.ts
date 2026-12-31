import { expect, test } from 'bun:test';
import { OBSERVATORY_PRIVACY } from '@product/observatory-shared/account-privacy';
import {
  liveSession,
  liveSessionResultSchema,
} from '@product/observatory-shared/live-session-query';
import {
  OBSERVATORY_OPERATIONS,
  watchLiveSession,
} from '@product/observatory-shared/observatory-operations';
import {
  ONLINE_NOW_LIMIT,
  onlineNow,
  onlineNowEntrySchema,
  onlineNowResultSchema,
} from '@product/observatory-shared/online-now-query';
import { OBSERVATORY_SUB } from '@product/observatory-shared/sub';

const SESSION = '5b0e7c2a-0000-4000-8000-0000000000a1';

const ENTRY = {
  sessionId: SESSION,
  username: 'bob',
  avatarConfig: null,
  accountId: 'acc-bob',
  place: 'spaces',
  activity: 'browsing',
  game: null,
  heartbeatAtMs: 1,
} as const;

test('online now answers entries bounded by the list limit', () => {
  expect(onlineNow.name).toBe('observatory.onlineNow');
  expect(onlineNow.sampleParams).toEqual({});
  expect(onlineNowEntrySchema.safeParse(ENTRY).success).toBe(true);
  expect(
    onlineNowResultSchema.safeParse({
      entries: Array.from({ length: ONLINE_NOW_LIMIT + 1 }, () => ENTRY),
    }).success
  ).toBe(false);
});

test('an open screen asks again by itself, for nobody is told about presence', () => {
  expect(onlineNow.entryChannel).toBe(false);
  expect(onlineNow.staleAfterMs).toBeLessThanOrEqual(10_000);
  expect(liveSession.entryChannel).toBe(false);
  expect(liveSession.staleAfterMs).toBeLessThanOrEqual(3_000);
});

test('a live session is either not online or online with who they are', () => {
  expect(liveSessionResultSchema.safeParse({ online: false }).success).toBe(
    true
  );
  expect(
    liveSessionResultSchema.safeParse({ online: true, entry: ENTRY }).success
  ).toBe(true);
  expect(liveSessionResultSchema.safeParse({ online: true }).success).toBe(
    false
  );
});

test('watching is a server operation that needs a connection and expires after thirty seconds', async () => {
  expect(watchLiveSession.name).toBe('observatory.watchLiveSession');
  expect(watchLiveSession.execution).toBe('server');
  expect(watchLiveSession.requiresOnline).toBe(true);
  expect(watchLiveSession.expiresAfterMs).toBe(30_000);
  const refused = await watchLiveSession.args['~standard'].validate({
    sessionId: 'not-a-session',
  });
  expect(refused.issues).toBeDefined();
});

test('the observatory sub registers both reads and the watch operation', async () => {
  expect(OBSERVATORY_SUB.queries.map((query) => query.name)).toEqual([
    'observatory.onlineNow',
    'observatory.liveSession',
  ]);
  expect(await OBSERVATORY_SUB.mutations()).toEqual([
    ...OBSERVATORY_OPERATIONS,
  ]);
  expect(OBSERVATORY_SUB.accountPrivacy).toBe(OBSERVATORY_PRIVACY);
});

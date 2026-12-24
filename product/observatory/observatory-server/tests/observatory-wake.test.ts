import { expect, test } from 'bun:test';
import {
  FRAME_TABLES,
  frameWake,
  PRESENCE_TABLES,
  presenceWake,
} from '@product/observatory-server/observatory-wake';
import { OBSERVATORY_TOPIC } from '@product/observatory-shared/live-session';
import { liveSession } from '@product/observatory-shared/live-session-query';
import { onlineNow } from '@product/observatory-shared/online-now-query';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { PubSub } from '@platform/pubsub-shared/interface';
import { openObservatoryEngine } from './observatory-engine';
import { testPopulation } from './observatory-fixture';

const SESSION = '5b0e7c2a-0000-4000-8000-0000000000a1';

function overlaps(left: readonly string[], right: readonly string[]) {
  return left.some((table) => right.includes(table));
}

async function sourcesOf(name: string, params: unknown) {
  const engine = await openObservatoryEngine({
    caller: 'granted',
    population: testPopulation().port,
  });
  try {
    await engine.live.heartbeat(
      { accountId: 'acc-bob', deviceId: 'dev-bob' },
      { place: 'spaces', activity: 'browsing', game: null }
    );
    const response = await engine.ask(name, params);
    if (response.status !== 'ok' || !('result' in response))
      throw new Error('no answer');
    return response.result.sources;
  } finally {
    await engine.dispose();
  }
}

test('a presence change wakes both reads, a new screen wakes only the watch', async () => {
  const listed = await sourcesOf(onlineNow.name, { filter: 'everyone' });
  const watched = await sourcesOf(liveSession.name, { sessionId: SESSION });
  expect(overlaps(PRESENCE_TABLES, listed)).toBe(true);
  expect(overlaps(PRESENCE_TABLES, watched)).toBe(true);
  expect(overlaps(FRAME_TABLES, listed)).toBe(false);
  expect(overlaps(FRAME_TABLES, watched)).toBe(true);
});

test('observers hear about presence and screens on the observatory topic as engine pushes', async () => {
  const engine = await openObservatoryEngine({
    caller: 'granted',
    population: testPopulation().port,
  });
  try {
    const time = createHarnessClock({ startMs: 1 });
    const heard: unknown[] = [];
    const pubsub: PubSub = {
      publish: async (topic, data) => {
        if (topic === OBSERVATORY_TOPIC) heard.push(data);
      },
      subscribe: () => () => undefined,
      status: () => 'connected',
      onStatus: () => () => undefined,
      close: () => undefined,
    };
    const wake = { pubsub, sql: engine.db, now: time.clock.now };
    await presenceWake(wake)();
    await frameWake(wake)();
    expect(heard).toMatchObject([
      { tables: [...PRESENCE_TABLES], pushSeq: '1' },
      { tables: [...FRAME_TABLES], pushSeq: '2' },
    ]);
    expect(heard).toHaveLength(2);
  } finally {
    await engine.dispose();
  }
});

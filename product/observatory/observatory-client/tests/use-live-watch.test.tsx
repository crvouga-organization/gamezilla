import { afterEach, expect, test } from 'bun:test';
import {
  KEEP_WATCHING_MS,
  useLiveWatch,
} from '@product/observatory-client/use-live-watch';
import { LIVE_WATCH_LEASE_MS } from '@product/observatory-shared/live-session';
import type { OnlineNowEntry } from '@product/observatory-shared/online-now-query';
import { Observation, SampleAction } from '@platform/ui-evidence-client/testing';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { availableAnswer, scriptedEngine } from './observatory-engine-double';

afterEach(cleanup);

const SESSION = '5b0e7c2a-0000-4000-8000-0000000000a1';

const BOB: OnlineNowEntry = {
  sessionId: SESSION,
  kind: 'person',
  syntheticUserId: null,
  paused: false,
  username: 'bob',
  avatarConfig: null,
  accountId: 'acc-bob',
  place: 'spaces',
  activity: 'browsing',
  game: null,
  heartbeatAtMs: 1,
};

function Probe() {
  const watch = useLiveWatch(() => SESSION);
  return (
    <Observation>
      <Observation testId="state">{watch.state().kind}</Observation>
      <SampleAction testId="retry" run={() => watch.retry()} />
    </Observation>
  );
}

function state() {
  return screen.getByTestId('state').textContent;
}

const WATCHES = {
  name: 'observatory.watchLiveSession',
  args: { sessionId: SESSION },
};

test('opening the screen asks for the session and starts the watch, never fetching itself', async () => {
  const device = scriptedEngine({ availability: 'reading' });
  render(() => (
    <device.Provider>
      <Probe />
    </device.Provider>
  ));
  await waitFor(() => expect(device.mutated).toEqual([WATCHES]));
  expect(device.asked).toEqual([
    { name: 'observatory.liveSession', params: { sessionId: SESSION } },
  ]);
  expect(state()).toBe('loading');
});

test('the lease is renewed on the injected clock only while someone is shown, and never beyond the lease', async () => {
  expect(KEEP_WATCHING_MS).toBeLessThan(LIVE_WATCH_LEASE_MS);
  const device = scriptedEngine({ availability: 'reading' });
  render(() => (
    <device.Provider>
      <Probe />
    </device.Provider>
  ));
  await waitFor(() => expect(device.mutated).toHaveLength(1));
  device.clock.clock.advance(KEEP_WATCHING_MS * 3);
  expect(device.mutated).toHaveLength(1);
  device.answer(availableAnswer({ online: true, entry: BOB, frame: null }));
  await waitFor(() => expect(state()).toBe('watching'));
  device.clock.clock.advance(KEEP_WATCHING_MS);
  flush();
  await waitFor(() => expect(device.mutated).toHaveLength(2));
  device.clock.clock.advance(KEEP_WATCHING_MS);
  await waitFor(() => expect(device.mutated).toHaveLength(3));
  device.answer(availableAnswer({ online: false }));
  await waitFor(() => expect(state()).toBe('offline'));
  device.clock.clock.advance(KEEP_WATCHING_MS * 3);
  expect(device.mutated).toHaveLength(3);
});

test('a watch the device refuses shows the failure with a retry that asks again', async () => {
  const device = scriptedEngine({ availability: 'reading' });
  device.refuseWrites();
  render(() => (
    <device.Provider>
      <Probe />
    </device.Provider>
  ));
  await waitFor(() => expect(state()).toBe('failed'));
  screen.getByTestId('retry').click();
  await waitFor(() => expect(device.mutated).toHaveLength(2));
  expect(device.refreshed()).toBe(1);
});

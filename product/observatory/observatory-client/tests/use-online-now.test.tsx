import { afterEach, expect, test } from 'bun:test';
import { useOnlineNow } from '@product/observatory-client/use-online-now';
import type { OnlineNowEntry } from '@product/observatory-shared/online-now-query';
import type { SyncState } from '@platform/sync-engine-snapshots-client/query-state';
import { Observation, SampleAction } from '@platform/ui-evidence-client/testing';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { availableAnswer, scriptedEngine } from './observatory-engine-double';

afterEach(cleanup);

const BOB: OnlineNowEntry = {
  sessionId: '5b0e7c2a-0000-4000-8000-0000000000a1',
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

function listed(sync: SyncState) {
  return availableAnswer({ entries: [BOB] }, sync);
}

function Probe(props: { readonly filter: 'everyone' | 'people' }) {
  const list = useOnlineNow(() => props.filter);
  return (
    <Observation>
      <Observation testId="names">
        {list
          .entries()
          ?.map((entry) => entry.username)
          .join(',') ?? 'unknown'}
      </Observation>
      <Observation testId="loading">{String(list.loading())}</Observation>
      <Observation testId="failed">{String(list.failed())}</Observation>
      <SampleAction testId="retry" run={() => list.retry()} />
    </Observation>
  );
}

function text(id: string) {
  return screen.getByTestId(id).textContent;
}

test('the list is unknown and loading until the device has answered, then shown with no network call of its own', async () => {
  const device = scriptedEngine({ availability: 'reading' });
  render(() => (
    <device.Provider>
      <Probe filter="people" />
    </device.Provider>
  ));
  await waitFor(() => expect(device.asked).toHaveLength(1));
  expect(device.asked[0]).toEqual({
    name: 'observatory.onlineNow',
    params: { filter: 'people' },
  });
  expect(text('names')).toBe('unknown');
  expect(text('loading')).toBe('true');
  device.answer(listed({ kind: 'synced' }));
  await waitFor(() => expect(text('names')).toBe('bob'));
  expect(text('loading')).toBe('false');
  expect(text('failed')).toBe('false');
});

test('a failed refresh keeps the last list and offers a retry through the engine', async () => {
  const device = scriptedEngine(listed({ kind: 'synced' }));
  render(() => (
    <device.Provider>
      <Probe filter="everyone" />
    </device.Provider>
  ));
  await waitFor(() => expect(text('names')).toBe('bob'));
  device.answer(listed({ kind: 'failed', reason: 'error' }));
  await waitFor(() => expect(text('failed')).toBe('true'));
  expect(text('names')).toBe('bob');
  screen.getByTestId('retry').click();
  await waitFor(() => expect(device.refreshed()).toBe(1));
  expect(device.mutated).toEqual([]);
});

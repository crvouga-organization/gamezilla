import { afterEach, expect, test } from 'bun:test';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { useLiveWatch } from '@product/observatory-client/use-live-watch';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { scriptedEngine } from './observatory-engine-double';

afterEach(cleanup);

const SESSION = '5b0e7c2a-0000-4000-8000-0000000000a1';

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

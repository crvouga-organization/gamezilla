import { afterEach, expect, test } from 'bun:test';
import { useLiveHeartbeatLoop } from '@product/observatory-client/live-session-reporter';
import {
  LIVE_HEARTBEAT_MS,
  type LiveHeartbeat,
} from '@product/observatory-shared/live-session';
import {
  ClockProvider,
  type VisibilityPort,
} from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

function controllableVisibility(initial = true) {
  let visible = initial;
  const listeners = new Set<() => void>();
  const port: VisibilityPort = {
    isVisible: () => visible,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    port,
    setVisible: (next: boolean) => {
      if (visible === next) return;
      visible = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

const BROWSING: LiveHeartbeat = {
  place: 'spaces',
  activity: 'browsing',
  game: null,
};

test('useLiveHeartbeatLoop pauses heartbeats while hidden, resumes on visible, and sends /end on unmount', async () => {
  const time = createHarnessClock();
  const visibility = controllableVisibility(true);
  let heartbeats = 0;
  let ends = 0;

  function Harness() {
    useLiveHeartbeatLoop({
      report: {
        heartbeat: async () => {
          heartbeats += 1;
          return { watched: false };
        },
        end: async () => {
          ends += 1;
          return true;
        },
      },
      activity: () => BROWSING,
      onWatched: () => undefined,
    });
    return null;
  }

  const view = render(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      visibility={visibility.port}
    >
      <Harness />
    </ClockProvider>
  ));
  flush();
  await settle();
  expect(heartbeats).toBe(1);

  time.clock.advance(LIVE_HEARTBEAT_MS);
  flush();
  await settle();
  expect(heartbeats).toBe(2);

  visibility.setVisible(false);
  time.clock.advance(LIVE_HEARTBEAT_MS * 5);
  flush();
  await settle();
  expect(heartbeats).toBe(2);

  visibility.setVisible(true);
  flush();
  await settle();
  expect(heartbeats).toBe(3);

  time.clock.advance(LIVE_HEARTBEAT_MS);
  flush();
  await settle();
  expect(heartbeats).toBe(4);

  view.unmount();
  await settle();
  expect(ends).toBe(1);
});
